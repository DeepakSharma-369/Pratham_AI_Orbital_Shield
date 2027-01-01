import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const MODEL_ID = 'gemini-3.5-flash-lite';

const SOLAR_CONSTANT_W_M2 = 1361;
const STEFAN_BOLTZMANN = 5.670374419e-8;
const TARGET_ABSORPTIVITY = 0.85;
const TARGET_EMISSIVITY = 0.82;
const FOCAL_SPOT_AREA_M2 = 3.2;

function computePhysics(diameterM: number, focusPercent: number) {
  const d = Math.min(150, Math.max(20, Number(diameterM) || 92));
  const f = Math.min(100, Math.max(10, Number(focusPercent) || 75));
  const area = Math.PI * (d / 2) ** 2;
  const powerW = area * SOLAR_CONSTANT_W_M2 * (f / 100);
  const powerMW = powerW / 1_000_000;
  const tempK = Math.pow(
    (TARGET_ABSORPTIVITY * powerW) /
      (TARGET_EMISSIVITY * STEFAN_BOLTZMANN * FOCAL_SPOT_AREA_M2),
    0.25
  );
  const tempC = Math.max(0, tempK - 273.15);
  return { d, f, area, powerMW, tempC };
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured in the server environment.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function sanitizeNumber(value: unknown, fallback: number, min = 0, max = 1e9) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeTelemetry(body: Record<string, unknown>) {
  return {
    lensActive: Boolean(body.lensActive),
    diameterM: sanitizeNumber(body.diameterM, 92, 20, 150),
    focusPercent: sanitizeNumber(body.focusPercent, 72, 10, 100),
    focusedPowerMW: sanitizeNumber(body.focusedPowerMW, 0, 0, 100),
    targetTempC: sanitizeNumber(body.targetTempC, 0, 0, 10000),
    activeDebrisCount: Math.round(
      sanitizeNumber(body.activeDebrisCount, 0, 0, 500)
    ),
    vaporizedCount: Math.round(sanitizeNumber(body.vaporizedCount, 0, 0, 10000)),
    fragmentedCount: Math.round(
      sanitizeNumber(body.fragmentedCount, 0, 0, 10000)
    ),
    nearMissAlerts: Math.round(sanitizeNumber(body.nearMissAlerts, 0, 0, 10000)),
    highestRiskSatellite:
      typeof body.highestRiskSatellite === 'string' &&
      body.highestRiskSatellite.trim().length > 0
        ? body.highestRiskSatellite.trim().slice(0, 48)
        : 'None currently flagged',
    closestDebrisKm:
      body.closestDebrisKm === null || body.closestDebrisKm === undefined
        ? null
        : Math.round(sanitizeNumber(body.closestDebrisKm, 0, 0, 50000)),
  };
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('GEMINI_API_KEY')) {
    return {
      status: 500,
      message:
        'Mission Director API key is unavailable. Please verify your secret in Settings > Secrets.',
    };
  }
  if (raw.includes('403') || raw.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      message:
        'Gemini API access was denied. Please check your API key in Settings > Secrets.',
    };
  }
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message:
        'Gemini API quota reached. Please wait briefly or verify billing in Settings > Secrets.',
    };
  }
  if (raw.includes('API_KEY_INVALID')) {
    return {
      status: 400,
      message:
        'The configured Gemini API key appears invalid. Please check Settings > Secrets.',
    };
  }
  return {
    status: 502,
    message: `Gemini Mission Director request failed: ${raw}`,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, model: MODEL_ID });
  });

  app.post('/api/gemini/mission-briefing', async (req: Request, res: Response) => {
    try {
      const ai = getGeminiClient();
      const t = sanitizeTelemetry((req.body ?? {}) as Record<string, unknown>);
      const physics = computePhysics(t.diameterM, t.focusPercent);

      const prompt = [
        'Analyze the following live orbital telemetry from Pratham: AI Orbital Shield (concept by Lead Innovator Deepak Sharma, Yamuna Nagar, Haryana, India):',
        `- Solar Lens Active: ${t.lensActive ? 'Yes (firing golden solar-thermal beam)' : 'No (standby)'}`,
        `- Solar Lens Diameter: ${t.diameterM.toFixed(0)} m (aperture area: ${physics.area.toFixed(1)} m²)`,
        `- Concentrator Focus: ${t.focusPercent.toFixed(0)}%`,
        `- Focused Solar Power: ${t.focusedPowerMW.toFixed(2)} MW (formula: A * 1361 W/m² * focus%)`,
        `- Target Focal Temperature: ${t.targetTempC.toFixed(0)} °C (Safe vaporization window: 1600–2550 °C; Thermal-shock fragmentation > 2550 °C)`,
        `- Active Incoming Debris: ${t.activeDebrisCount}`,
        `- Debris Vaporized: ${t.vaporizedCount}`,
        `- Debris Fragmented (over-temp > 2550 °C): ${t.fragmentedCount}`,
        `- Cumulative Near-Miss Collision Alerts: ${t.nearMissAlerts}`,
        `- Highest-Risk Humanitarian Satellite: ${t.highestRiskSatellite}`,
        `- Closest Debris Pass Distance: ${t.closestDebrisKm !== null ? `${t.closestDebrisKm} km` : 'No active track'}`,
        '',
        'Provide a concise, scientifically grounded 3-point mission briefing referencing these exact numbers.',
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: MODEL_ID,
        system_instruction:
          'You are the AI Mission Director for Pratham: AI Orbital Shield, an orbital solar-thermal debris remediation system protecting three humanitarian satellites: INSAT-Weather, NavIC-GPS, and Global-Comms. Be crisp, scientifically accurate, and concise. Each of the 3 briefing points must be 2 short sentences max.',
        input: prompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              threatLevel: {
                type: 'string',
                enum: ['Low', 'Elevated', 'Critical'],
              },
              summaryLine: {
                type: 'string',
                description:
                  'One concise sentence summarizing current orbital safety and lens thermal state.',
              },
              satelliteProtection: {
                type: 'string',
                description:
                  'Point 1: Humanitarian satellite protection assessment covering INSAT-Weather, NavIC-GPS, and Global-Comms.',
              },
              thermalOptimization: {
                type: 'string',
                description:
                  'Point 2: Thermal optimization advice referencing MW power, °C focal temperature, and the 2550 °C fragmentation threshold.',
              },
              tacticalNextSteps: {
                type: 'string',
                description:
                  'Point 3: Specific recommended lens diameter, focus percentage, and firing sequence next steps.',
              },
            },
            required: [
              'threatLevel',
              'summaryLine',
              'satelliteProtection',
              'thermalOptimization',
              'tacticalNextSteps',
            ],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({
          error: 'Gemini returned an empty mission briefing response.',
        });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        threatLevel: 'Low' | 'Elevated' | 'Critical';
        summaryLine: string;
        satelliteProtection: string;
        thermalOptimization: string;
        tacticalNextSteps: string;
      };

      res.json({
        ...parsed,
        modelUsed: MODEL_ID,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/gemini/auto-tune', async (req: Request, res: Response) => {
    try {
      const ai = getGeminiClient();
      const t = sanitizeTelemetry((req.body ?? {}) as Record<string, unknown>);

      const prompt = [
        'Recommend safe optimal orbital solar lens parameters for Pratham: AI Orbital Shield.',
        'Physics model:',
        '- Aperture Area A = pi * (diameterM / 2)^2',
        '- Focused Power (W) = A * 1361 * (focusPercent / 100)',
        '- Target Focal Temp (K) = ((0.85 * PowerW) / (0.82 * 5.670374419e-8 * 3.2))^0.25',
        '- Target Focal Temp (°C) = TempK - 273.15',
        '- Optimal Safe Vaporization Window: 2200 °C to 2490 °C (fast complete vaporization with safety margin strictly below the 2550 °C fragmentation threshold).',
        'Current live telemetry:',
        `- Current Diameter: ${t.diameterM.toFixed(0)} m, Current Focus: ${t.focusPercent.toFixed(0)}%`,
        `- Current Power: ${t.focusedPowerMW.toFixed(2)} MW, Current Temp: ${t.targetTempC.toFixed(0)} °C`,
        `- Active Debris: ${t.activeDebrisCount}, Vaporized: ${t.vaporizedCount}, Fragmented: ${t.fragmentedCount}, Near-Miss Alerts: ${t.nearMissAlerts}`,
        '',
        'Choose an integer diameterM between 20 and 150 and an integer focusPercent between 10 and 100 that puts the focal temperature near 2300–2480 °C (roughly 8.2–10.1 MW). Provide a crisp 1–2 sentence scientific rationale.',
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: MODEL_ID,
        system_instruction:
          'You are an orbital thermal control AI engineer. Select exact numeric solar lens parameters that maximize safe debris vaporization while staying strictly below 2550 °C to prevent Kessler fragmentation.',
        input: prompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              diameterM: { type: 'integer' },
              focusPercent: { type: 'integer' },
              rationale: { type: 'string' },
            },
            required: ['diameterM', 'focusPercent', 'rationale'],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({
          error: 'Gemini returned an empty auto-tune response.',
        });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        diameterM: number;
        focusPercent: number;
        rationale: string;
      };

      const safeDiameter = Math.round(
        Math.min(150, Math.max(20, Number(parsed.diameterM) || 100))
      );
      let safeFocus = Math.round(
        Math.min(100, Math.max(10, Number(parsed.focusPercent) || 78))
      );

      // Physics guard: ensure AI-selected parameters never exceed the 2550 °C safety ceiling
      let check = computePhysics(safeDiameter, safeFocus);
      while (check.tempC > 2510 && safeFocus > 10) {
        safeFocus -= 1;
        check = computePhysics(safeDiameter, safeFocus);
      }

      res.json({
        diameterM: safeDiameter,
        focusPercent: safeFocus,
        estimatedPowerMW: check.powerMW,
        estimatedTempC: check.tempC,
        rationale:
          typeof parsed.rationale === 'string' && parsed.rationale.trim()
            ? parsed.rationale.trim()
            : `Tuned aperture to ${safeDiameter} m at ${safeFocus}% focus to hold focal temperature safely below 2550 °C.`,
        modelUsed: MODEL_ID,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.use('*', async (req: Request, res: Response, next) => {
      if (req.originalUrl.startsWith('/api')) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        let html = fs.readFileSync(indexPath, 'utf-8');
        html = await vite.transformIndexHtml(req.originalUrl, html);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Pratham: AI Orbital Shield running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
