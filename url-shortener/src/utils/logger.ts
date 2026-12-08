import pino from 'pino';

export const logger = pino({
  redact: ["req.headers['x-workspace-key']"],
  level: process.env.LOG_LEVEL ?? 'info',
  transport:
    process.env.NODE_ENV === 'development'
      ? { target: 'pino-pretty', options: { colorize: true } }
      : undefined,
});
