const express = require('express');

const employeesRouter      = require('./routes/employees');
const shiftsRouter         = require('./routes/shifts');
const availabilityRouter   = require('./routes/availability');
const timeOffRouter        = require('./routes/timeOffRequests');

const app = express();

app.use(express.json());

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use('/api/employees',          employeesRouter);
app.use('/api/shifts',             shiftsRouter);
app.use('/api/availability',       availabilityRouter);
app.use('/api/time-off-requests',  timeOffRouter);

// ─── 404 catch-all ────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.path}` });
});

// ─── Global error handler ─────────────────────────────────────────────────────
app.use((err, req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error', detail: err.message });
});

// ─── Start ────────────────────────────────────────────────────────────────────
const PORT = 3000;
app.listen(PORT, () => {
  console.log(`Shift Scheduler API running on http://localhost:${PORT}`);
  console.log('Endpoints:');
  console.log('  /api/employees');
  console.log('  /api/shifts');
  console.log('  /api/availability');
  console.log('  /api/time-off-requests');
});

module.exports = app;
