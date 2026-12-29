import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import { env } from './config/env';
import { prisma } from './config/db';
import { errorHandler } from './middlewares/error.middleware';
import { authRouter } from './modules/auth/auth.routes';
import { usersRouter } from './modules/users/users.routes';
import { departmentsRouter } from './modules/departments/departments.routes';
import { employeesRouter } from './modules/employees/employees.routes';
import { schedulesRouter } from './modules/schedules/schedules.routes';
import { excelRouter } from './modules/excel/excel.routes';
import { reportsRouter } from './modules/reports/reports.routes';
import { backupRouter } from './modules/backup/backup.routes';
import { overtimeRouter } from './modules/overtime/overtime.routes';
import { leaveRequestsRouter } from './modules/leave-requests/leave-requests.routes';
import { leaveLedgerRouter } from './modules/leave-ledger/leave-ledger.routes';
import { dashboardRouter } from './modules/dashboard/dashboard.routes';
import { caddieRouter } from './modules/caddie/caddie.routes';
import { timesheetsRouter } from './modules/timesheets/timesheets.routes';
import { systemLogsRouter } from './modules/system-logs/system-logs.routes';
import { zaloBotRouter, zaloCronRouter, zaloWebhookRouter } from './modules/zalo-bot/zalo-bot.routes';
import { botBdSyncRouter } from './modules/integrations/bot-bd-sync.routes';
import { realtimeRouter } from './modules/realtime/realtime.routes';
import { realtimeAutoBumpMiddleware } from './modules/realtime/realtime.middleware';
import { pushRouter } from './modules/push/push.routes';
import { calendarRouter } from './modules/calendar/calendar.routes';

export function createApp() {
  const app = express();

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (env.ALLOWED_ORIGINS.includes(origin) || env.ALLOWED_ORIGINS.includes('*')) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
    })
  );
  app.use(compression());
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));
  app.use(realtimeAutoBumpMiddleware);

  app.get('/api/v1/health', async (req, res) => {
    const checkDb = req.query.db === '1' || req.query.db === 'true';
    let dbStatus: 'skipped' | 'ok' | 'error' = 'skipped';
    if (checkDb) {
      try {
        await prisma.$queryRaw`SELECT 1`;
        dbStatus = 'ok';
      } catch {
        dbStatus = 'error';
      }
    }
    res.status(dbStatus === 'error' ? 503 : 200).json({
      success: dbStatus !== 'error',
      data: {
        status: dbStatus === 'error' ? 'degraded' : 'ok',
        db: dbStatus,
        timestamp: new Date().toISOString(),
      },
    });
  });

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/users', usersRouter);
  app.use('/api/v1/departments', departmentsRouter);
  app.use('/api/v1/employees', employeesRouter);
  app.use('/api/v1/schedules', schedulesRouter);
  app.use('/api/v1/excel', excelRouter);
  app.use('/api/v1/reports', reportsRouter);
  app.use('/api/v1/backup', backupRouter);
  app.use('/api/v1/overtime', overtimeRouter);
  app.use('/api/v1/leave-requests', leaveRequestsRouter);
  app.use('/api/v1/leave-ledger', leaveLedgerRouter);
  app.use('/api/v1/dashboard', dashboardRouter);
  app.use('/api/v1/caddie', caddieRouter);
  app.use('/api/v1/timesheets', timesheetsRouter);
  app.use('/api/v1/system-logs', systemLogsRouter);
  app.use('/api/v1/zalo-bot/cron', zaloCronRouter);
  app.use('/api/v1/zalo-bot', zaloBotRouter);
  app.use('/api/v1/integrations/zalo/webhook', zaloWebhookRouter);
  app.use('/api/v1/integrations/bot-bd', botBdSyncRouter);
  app.use('/api/v1/realtime', realtimeRouter);
  app.use('/api/v1/push', pushRouter);
  app.use('/api/v1/calendar', calendarRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Endpoint không tồn tại.' },
    });
  });

  // Tùy chọn chạy chung FE + BE trên 1 process duy nhất (Render / Koyeb / Railway)
  const clientDistDir = path.resolve(__dirname, '../../client/dist');
  if (env.SERVE_STATIC === 'true' && fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  } else {
    app.use((_req, res) => {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Endpoint không tồn tại.' },
      });
    });
  }

  app.use(errorHandler);

  return app;
}
