import http from 'http';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import mongoose from 'mongoose';

import { connectDB, closeDatabaseConnection } from './config/db.js';
import { initSocket } from './services/socketService.js';
import { errorHandler } from './middleware/errorHandler.js';

// Route Imports
import authRoutes from './routes/authRoutes.js';
import businessRoutes from './routes/businessRoutes.js';
import serviceRoutes from './routes/serviceRoutes.js';
import queueRoutes from './routes/queueRoutes.js';
import tokenRoutes from './routes/tokenRoutes.js';
import qrRoutes from './routes/qrRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import officeRoutes from './routes/officeRoutes.js';
import customerRoutes from './routes/customerRoutes.js';
import voiceWebhookRoutes from './routes/voiceWebhookRoutes.js';
import { startVoiceCallScheduler, stopVoiceCallScheduler } from './services/voiceCallScheduler.js';

import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '.env') });
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;
const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

function getAllowedCorsOrigins() {
  const raw = [
    process.env.CORS_ORIGINS,
    process.env.FRONTEND_URL,
    process.env.CLIENT_URL,
  ]
    .filter(Boolean)
    .join(',');

  return raw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

const allowedCorsOrigins = getAllowedCorsOrigins();

// Middleware
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow mobile apps, curl, or direct requests without origin
      if (!origin) return callback(null, true);
      const normalized = origin.replace(/\/+$/, '');
      if (process.env.NODE_ENV !== 'production' || allowedCorsOrigins.length === 0) {
        return callback(null, true);
      }
      if (allowedCorsOrigins.includes(normalized)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS policy`));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// Security HTTP Headers
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=()');
  next();
});

// Health Check Endpoint
app.get('/api/health', (req, res) => {
  const dbState = mongoose.connection.readyState;
  const states = ['Disconnected', 'Connected', 'Connecting', 'Disconnecting'];
  res.status(200).json({
    status: 'ok',
    service: 'QueueLess API',
    database: states[dbState] || 'Unknown',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/businesses', businessRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/queues', queueRoutes);
app.use('/api/tokens', tokenRoutes);
app.use('/api/qr', qrRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/office', officeRoutes);
app.use('/api/customer', customerRoutes);
app.use('/api/voice/webhook', voiceWebhookRoutes);

// Serve built React frontend (dist/) when deployed as a unified Railway/Node service
import fs from 'fs';
const distDir = path.resolve(__dirname, '../dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.originalUrl.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// Catch-all for undefined API routes
app.use('*', (req, res) => {
  res.status(404).json({
    success: false,
    message: `Resource not found on endpoint: ${req.method} ${req.originalUrl}`,
  });
});

// Centralized Error Handler Middleware
app.use(errorHandler);

// Create HTTP server & attach Socket.IO
const server = http.createServer(app);
initSocket(server, allowedCorsOrigins.length ? allowedCorsOrigins : [CLIENT_URL]);

// Server startup: Connect to MongoDB first, then listen
async function startServer() {
  try {
    console.log('⏳ Connecting to MongoDB...');
    await connectDB();

    server.listen(PORT, '0.0.0.0', () => {
      console.log(`🚀 [Server] QueueLess API running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
      console.log(`🔗 [API Health] http://localhost:${PORT}/api/health`);
      startVoiceCallScheduler();
    });
  } catch (error) {
    console.error('❌ Failed to start QueueLess server due to database connection error:', error.message);
    process.exit(1);
  }
}

// Graceful Termination Handlers
async function gracefulShutdown(signal) {
  console.log(`\n🛑 Received ${signal}. Shutting down QueueLess server gracefully...`);
  stopVoiceCallScheduler();
  server.close(async () => {
    console.log('🔌 HTTP and WebSocket servers closed.');
    await closeDatabaseConnection();
    process.exit(0);
  });

  // Force shutdown after 10s timeout
  setTimeout(() => {
    console.error('⚠️ Could not close connections in time, forcefully shutting down.');
    process.exit(1);
  }, 10000);
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

if (process.env.NODE_ENV !== 'test') {
  startServer();
}

export { app, server, startServer };
