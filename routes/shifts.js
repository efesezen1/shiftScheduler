const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');

const router = express.Router();

// ─── Role Hierarchy ───────────────────────────────────────────────────────────
const ROLE_RANK = { Junior: 1, Senior: 2 };
const ELEVEN_HOURS_MS = 11 * 60 * 60 * 1000;

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Returns ISO week bounds (Mon 00:00 → next Mon 00:00) for a given datetime string. */
function getWeekBounds(datetimeStr) {
  const d = new Date(datetimeStr);
  const dow = d.getDay(); // 0 = Sunday
  const daysFromMonday = dow === 0 ? 6 : dow - 1;
  const monday = new Date(d);
  monday.setDate(d.getDate() - daysFromMonday);
  monday.setHours(0, 0, 0, 0);
  const nextMonday = new Date(monday);
  nextMonday.setDate(monday.getDate() + 7);
  return { weekStart: monday.toISOString(), weekEnd: nextMonday.toISOString() };
}

/** Calculates shift duration in hours. */
function shiftHours(shift) {
  return (new Date(shift.end_time) - new Date(shift.start_time)) / 3_600_000;
}

/**
 * Validates all scheduling constraints when assigning an employee to a shift.
 * Returns an object { status, error } on failure, or null on success.
 *
 * Constraint order (fail-fast):
 *   1. Role match
 *   2. Overlap with another assigned shift
 *   3. Approved time-off conflict
 *   4. Weekly hours cap
 *   5. 11-hour rest period
 */
function validateAssignment(shift, employeeId) {
  const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(employeeId);
  if (!employee) return { status: 404, error: 'Employee not found' };

  // 1. Role check ──────────────────────────────────────────────────────────────
  if (ROLE_RANK[employee.role] < ROLE_RANK[shift.required_role]) {
    return {
      status: 409,
      error: `Insufficient Role: Employee is ${employee.role} but shift requires ${shift.required_role}`
    };
  }

  // 2. Overlap check ───────────────────────────────────────────────────────────
  //    Two shifts overlap if: existing.start < new.end AND existing.end > new.start
  const overlapping = db.prepare(`
    SELECT id FROM shifts
    WHERE assigned_employee_id = ?
      AND id != ?
      AND start_time < ?
      AND end_time   > ?
  `).all(employeeId, shift.id, shift.end_time, shift.start_time);

  if (overlapping.length > 0) {
    return {
      status: 409,
      error: 'Overlap Conflict: Employee is already assigned to a shift during this time period'
    };
  }

  // 3. Approved time-off check ─────────────────────────────────────────────────
  //    Convert shift datetimes to date strings for comparison
  const shiftStartDate = shift.start_time.slice(0, 10); // "YYYY-MM-DD"
  const shiftEndDate   = shift.end_time.slice(0, 10);

  const timeOff = db.prepare(`
    SELECT id FROM time_off_requests
    WHERE employee_id = ?
      AND status = 'Approved'
      AND start_date <= ?
      AND end_date   >= ?
  `).get(employeeId, shiftEndDate, shiftStartDate);

  if (timeOff) {
    return {
      status: 409,
      error: 'Time Off Conflict: Employee has an approved time-off request covering this shift'
    };
  }

  // 4. Weekly hours cap ────────────────────────────────────────────────────────
  const { weekStart, weekEnd } = getWeekBounds(shift.start_time);

  const weekShifts = db.prepare(`
    SELECT start_time, end_time FROM shifts
    WHERE assigned_employee_id = ?
      AND id != ?
      AND start_time >= ?
      AND start_time <  ?
  `).all(employeeId, shift.id, weekStart, weekEnd);

  const currentWeekHours = weekShifts.reduce((sum, s) => sum + shiftHours(s), 0);
  const newShiftHours    = shiftHours(shift);
  const projectedTotal   = currentWeekHours + newShiftHours;

  if (projectedTotal > employee.max_weekly_hours) {
    return {
      status: 409,
      error: `Weekly Limit Exceeded: Assignment would reach ${projectedTotal.toFixed(2)}h, exceeding the ${employee.max_weekly_hours}h weekly cap`
    };
  }

  // 5. Rest period (≥ 11 h between consecutive shifts) ─────────────────────────
  const allEmployeeShifts = db.prepare(`
    SELECT start_time, end_time FROM shifts
    WHERE assigned_employee_id = ?
      AND id != ?
  `).all(employeeId, shift.id);

  const newStartMs = new Date(shift.start_time).getTime();
  const newEndMs   = new Date(shift.end_time).getTime();

  for (const s of allEmployeeShifts) {
    const exStartMs = new Date(s.start_time).getTime();
    const exEndMs   = new Date(s.end_time).getTime();

    // New shift starts after existing ends → check gap forward
    if (newStartMs >= exEndMs && newStartMs - exEndMs < ELEVEN_HOURS_MS) {
      return {
        status: 409,
        error: 'Rest Period Violation: Less than 11 hours of rest between consecutive shifts'
      };
    }
    // New shift ends before existing starts → check gap backward
    if (newEndMs <= exStartMs && exStartMs - newEndMs < ELEVEN_HOURS_MS) {
      return {
        status: 409,
        error: 'Rest Period Violation: Less than 11 hours of rest between consecutive shifts'
      };
    }
  }

  return null; // all checks passed
}

// ─── Routes ───────────────────────────────────────────────────────────────────

// GET /api/shifts
router.get('/', (req, res) => {
  res.json(db.prepare('SELECT * FROM shifts').all());
});

// GET /api/shifts/:id
router.get('/:id', (req, res) => {
  const shift = db.prepare('SELECT * FROM shifts WHERE id = ?').get(req.params.id);
  if (!shift) return res.status(404).json({ error: 'Shift not found' });
  res.json(shift);
});

// POST /api/shifts
router.post('/', (req, res) => {
  const { start_time, end_time, required_role, assigned_employee_id } = req.body;

  if (!start_time || !end_time || !required_role) {
    return res.status(400).json({ error: 'Missing required fields: start_time, end_time, required_role' });
  }
  if (!['Junior', 'Senior'].includes(required_role)) {
    return res.status(400).json({ error: 'required_role must be Junior or Senior' });
  }
  if (new Date(end_time) <= new Date(start_time)) {
    return res.status(400).json({ error: 'end_time must be after start_time' });
  }

  const id = uuidv4();
  const shift = { id, start_time, end_time, required_role, assigned_employee_id: assigned_employee_id || null };

  // If creating a shift that is already assigned, validate immediately
  if (shift.assigned_employee_id) {
    const conflict = validateAssignment(shift, shift.assigned_employee_id);
    if (conflict) return res.status(conflict.status).json({ error: conflict.error });
  }

  db.prepare(`
    INSERT INTO shifts (id, start_time, end_time, required_role, assigned_employee_id)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, start_time, end_time, required_role, shift.assigned_employee_id);

  res.status(201).json(db.prepare('SELECT * FROM shifts WHERE id = ?').get(id));
});

// PUT /api/shifts/:id  — partial-merge semantics; runs all constraints when employee is assigned
router.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM shifts WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Shift not found' });

  const updated = {
    id:                   existing.id,
    start_time:           req.body.start_time    ?? existing.start_time,
    end_time:             req.body.end_time      ?? existing.end_time,
    required_role:        req.body.required_role ?? existing.required_role,
    assigned_employee_id: Object.prototype.hasOwnProperty.call(req.body, 'assigned_employee_id')
      ? req.body.assigned_employee_id
      : existing.assigned_employee_id
  };

  if (!['Junior', 'Senior'].includes(updated.required_role)) {
    return res.status(400).json({ error: 'required_role must be Junior or Senior' });
  }
  if (new Date(updated.end_time) <= new Date(updated.start_time)) {
    return res.status(400).json({ error: 'end_time must be after start_time' });
  }

  // Run constraints whenever the shift has (or will have) an assigned employee
  if (updated.assigned_employee_id) {
    const conflict = validateAssignment(updated, updated.assigned_employee_id);
    if (conflict) return res.status(conflict.status).json({ error: conflict.error });
  }

  db.prepare(`
    UPDATE shifts
    SET start_time = ?, end_time = ?, required_role = ?, assigned_employee_id = ?
    WHERE id = ?
  `).run(updated.start_time, updated.end_time, updated.required_role, updated.assigned_employee_id, existing.id);

  res.json(db.prepare('SELECT * FROM shifts WHERE id = ?').get(existing.id));
});

// DELETE /api/shifts/:id
router.delete('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM shifts WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Shift not found' });
  db.prepare('DELETE FROM shifts WHERE id = ?').run(req.params.id);
  res.json({ message: 'Shift deleted', id: req.params.id });
});

module.exports = router;
