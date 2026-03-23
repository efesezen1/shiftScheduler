const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');

const router = express.Router();

// GET /api/employees
router.get('/', (req, res) => {
  const employees = db.prepare('SELECT * FROM employees').all();
  res.json(employees);
});

// GET /api/employees/:id
router.get('/:id', (req, res) => {
  const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(req.params.id);
  if (!employee) return res.status(404).json({ error: 'Employee not found' });
  res.json(employee);
});

// POST /api/employees
router.post('/', (req, res) => {
  const { name, role, hourly_rate, max_weekly_hours } = req.body;

  if (!name || !role || hourly_rate == null || max_weekly_hours == null) {
    return res.status(400).json({ error: 'Missing required fields: name, role, hourly_rate, max_weekly_hours' });
  }
  if (!['Junior', 'Senior'].includes(role)) {
    return res.status(400).json({ error: 'Role must be Junior or Senior' });
  }

  const id = uuidv4();
  db.prepare(`
    INSERT INTO employees (id, name, role, hourly_rate, max_weekly_hours)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, name, role, hourly_rate, max_weekly_hours);

  const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
  res.status(201).json(employee);
});

// PUT /api/employees/:id
router.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM employees WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Employee not found' });

  const name            = req.body.name            ?? existing.name;
  const role            = req.body.role            ?? existing.role;
  const hourly_rate     = req.body.hourly_rate     ?? existing.hourly_rate;
  const max_weekly_hours = req.body.max_weekly_hours ?? existing.max_weekly_hours;

  if (!['Junior', 'Senior'].includes(role)) {
    return res.status(400).json({ error: 'Role must be Junior or Senior' });
  }

  db.prepare(`
    UPDATE employees SET name = ?, role = ?, hourly_rate = ?, max_weekly_hours = ?
    WHERE id = ?
  `).run(name, role, hourly_rate, max_weekly_hours, req.params.id);

  res.json(db.prepare('SELECT * FROM employees WHERE id = ?').get(req.params.id));
});

// DELETE /api/employees/:id
router.delete('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM employees WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Employee not found' });
  db.prepare('DELETE FROM employees WHERE id = ?').run(req.params.id);
  res.json({ message: 'Employee deleted', id: req.params.id });
});

module.exports = router;
