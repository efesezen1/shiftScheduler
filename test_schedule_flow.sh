#!/usr/bin/env bash
# ============================================================
#  Constraint-Based Staff Scheduling — E2E Validation Script
#  Tools allowed: curl, grep, sed  (no jq)
# ============================================================

BASE_URL="http://localhost:3000/api"
PASS=0
FAIL=0

assert_pass() { echo "  PASS: $1"; PASS=$((PASS + 1)); }
assert_fail() { echo "  FAIL: $1"; FAIL=$((FAIL + 1)); }

check_status() {
  local label="$1" response="$2" expected_status="$3"
  echo "$response" | grep -q "HTTP_STATUS:${expected_status}" \
    && assert_pass "$label — HTTP $expected_status received" \
    || assert_fail "$label — expected HTTP $expected_status, got: $(echo "$response" | grep -o 'HTTP_STATUS:[0-9]*')"
}

check_error() {
  local label="$1" response="$2" pattern="$3"
  echo "$response" | grep -q "$pattern" \
    && assert_pass "$label — error '$pattern' detected" \
    || assert_fail "$label — expected error '$pattern' not found in: $response"
}

# ────────────────────────────────────────────────────────────
echo ""
echo "══════════════════════════════════════════════════════"
echo " SETUP: Creating employees and shifts"
echo "══════════════════════════════════════════════════════"

# ── Create Senior employee (20 h/week cap) ───────────────────
echo ""
echo "[1] Creating Senior employee Max (max 20 h/week)..."
RESPONSE=$(curl -s -w "\nHTTP_STATUS:%{http_code}" -X POST "$BASE_URL/employees" \
  -H "Content-Type: application/json" \
  -d '{"name":"Max","role":"Senior","hourly_rate":30,"max_weekly_hours":20}')

check_status "Create Senior employee" "$RESPONSE" "201"
EMP_ID=$(echo "$RESPONSE" | grep -o '"id":"[^"]*' | head -1 | sed 's/"id":"//')
echo "  Senior Employee ID: $EMP_ID"

# ── Create Junior employee ───────────────────────────────────
echo ""
echo "[2] Creating Junior employee Joe..."
RESPONSE=$(curl -s -w "\nHTTP_STATUS:%{http_code}" -X POST "$BASE_URL/employees" \
  -H "Content-Type: application/json" \
  -d '{"name":"Joe","role":"Junior","hourly_rate":18,"max_weekly_hours":40}')

check_status "Create Junior employee" "$RESPONSE" "201"
JUNIOR_ID=$(echo "$RESPONSE" | grep -o '"id":"[^"]*' | head -1 | sed 's/"id":"//')
echo "  Junior Employee ID: $JUNIOR_ID"

# ── Shift 1: Mon 08:00–16:00 (8 h) ──────────────────────────
echo ""
echo "[3] Creating Shift 1 — Mon 2024-01-15 08:00–16:00 (8 h, Senior)..."
RESPONSE=$(curl -s -w "\nHTTP_STATUS:%{http_code}" -X POST "$BASE_URL/shifts" \
  -H "Content-Type: application/json" \
  -d '{"start_time":"2024-01-15T08:00:00","end_time":"2024-01-15T16:00:00","required_role":"Senior"}')

check_status "Create Shift 1" "$RESPONSE" "201"
SHIFT1_ID=$(echo "$RESPONSE" | grep -o '"id":"[^"]*' | head -1 | sed 's/"id":"//')
echo "  Shift 1 ID: $SHIFT1_ID"

# ── Shift 2: Mon 12:00–20:00 (8 h, overlaps Shift 1) ────────
echo ""
echo "[4] Creating Shift 2 — Mon 2024-01-15 12:00–20:00 (8 h, overlaps Shift 1)..."
RESPONSE=$(curl -s -w "\nHTTP_STATUS:%{http_code}" -X POST "$BASE_URL/shifts" \
  -H "Content-Type: application/json" \
  -d '{"start_time":"2024-01-15T12:00:00","end_time":"2024-01-15T20:00:00","required_role":"Senior"}')

check_status "Create Shift 2 (overlapping)" "$RESPONSE" "201"
SHIFT2_ID=$(echo "$RESPONSE" | grep -o '"id":"[^"]*' | head -1 | sed 's/"id":"//')
echo "  Shift 2 ID: $SHIFT2_ID"

# ────────────────────────────────────────────────────────────
echo ""
echo "══════════════════════════════════════════════════════"
echo " TEST 1: Success — Assign Shift 1 to Senior employee"
echo "══════════════════════════════════════════════════════"

echo ""
echo "[5] Assigning Shift 1 to Max (should succeed — 200 OK)..."
RESPONSE=$(curl -s -w "\nHTTP_STATUS:%{http_code}" -X PUT "$BASE_URL/shifts/$SHIFT1_ID" \
  -H "Content-Type: application/json" \
  -d "{\"assigned_employee_id\":\"$EMP_ID\"}")

echo "  Response body: $(echo "$RESPONSE" | grep -v 'HTTP_STATUS')"
check_status "Assign Shift 1 (success)" "$RESPONSE" "200"

# ────────────────────────────────────────────────────────────
echo ""
echo "══════════════════════════════════════════════════════"
echo " TEST 2: Overlap Conflict"
echo "══════════════════════════════════════════════════════"

echo ""
echo "[6] Assigning Shift 2 (12:00–20:00) to Max — overlaps Shift 1 (08:00–16:00)..."
RESPONSE=$(curl -s -X PUT "$BASE_URL/shifts/$SHIFT2_ID" \
  -H "Content-Type: application/json" \
  -d "{\"assigned_employee_id\":\"$EMP_ID\"}")

echo "  Response: $RESPONSE"
check_error "Overlap Conflict rejection" "$RESPONSE" "Overlap Conflict"

# ────────────────────────────────────────────────────────────
echo ""
echo "══════════════════════════════════════════════════════"
echo " TEST 3: Weekly Hours Cap (20 h limit)"
echo "══════════════════════════════════════════════════════"

# ── Shift 3: Tue 08:00–16:00 (8 h, no overlap) ──────────────
echo ""
echo "[7] Creating Shift 3 — Tue 2024-01-16 08:00–16:00 (8 h)..."
RESPONSE=$(curl -s -w "\nHTTP_STATUS:%{http_code}" -X POST "$BASE_URL/shifts" \
  -H "Content-Type: application/json" \
  -d '{"start_time":"2024-01-16T08:00:00","end_time":"2024-01-16T16:00:00","required_role":"Senior"}')

check_status "Create Shift 3" "$RESPONSE" "201"
SHIFT3_ID=$(echo "$RESPONSE" | grep -o '"id":"[^"]*' | head -1 | sed 's/"id":"//')
echo "  Shift 3 ID: $SHIFT3_ID"

echo ""
echo "[8] Assigning Shift 3 to Max (8 h + 8 h = 16 h total, under 20 h cap — should succeed)..."
RESPONSE=$(curl -s -w "\nHTTP_STATUS:%{http_code}" -X PUT "$BASE_URL/shifts/$SHIFT3_ID" \
  -H "Content-Type: application/json" \
  -d "{\"assigned_employee_id\":\"$EMP_ID\"}")

echo "  Response body: $(echo "$RESPONSE" | grep -v 'HTTP_STATUS')"
check_status "Assign Shift 3 (16 h total)" "$RESPONSE" "200"

# ── Shift 4: Wed 08:00–16:00 (8 h) → would push to 24 h > 20 h cap ───
echo ""
echo "[9] Creating Shift 4 — Wed 2024-01-17 08:00–16:00 (8 h)..."
RESPONSE=$(curl -s -w "\nHTTP_STATUS:%{http_code}" -X POST "$BASE_URL/shifts" \
  -H "Content-Type: application/json" \
  -d '{"start_time":"2024-01-17T08:00:00","end_time":"2024-01-17T16:00:00","required_role":"Senior"}')

check_status "Create Shift 4" "$RESPONSE" "201"
SHIFT4_ID=$(echo "$RESPONSE" | grep -o '"id":"[^"]*' | head -1 | sed 's/"id":"//')
echo "  Shift 4 ID: $SHIFT4_ID"

echo ""
echo "[10] Assigning Shift 4 to Max (8+8+8 = 24 h — EXCEEDS 20 h cap)..."
RESPONSE=$(curl -s -X PUT "$BASE_URL/shifts/$SHIFT4_ID" \
  -H "Content-Type: application/json" \
  -d "{\"assigned_employee_id\":\"$EMP_ID\"}")

echo "  Response: $RESPONSE"
check_error "Weekly Limit Exceeded rejection" "$RESPONSE" "Weekly Limit Exceeded"

# ────────────────────────────────────────────────────────────
echo ""
echo "══════════════════════════════════════════════════════"
echo " TEST 4: Insufficient Role (Junior → Senior shift)"
echo "══════════════════════════════════════════════════════"

# ── Create a Senior-required shift on a different day ────────
echo ""
echo "[11] Creating Shift 5 — Thu 2024-01-18 08:00–16:00 (Senior required)..."
RESPONSE=$(curl -s -w "\nHTTP_STATUS:%{http_code}" -X POST "$BASE_URL/shifts" \
  -H "Content-Type: application/json" \
  -d '{"start_time":"2024-01-18T08:00:00","end_time":"2024-01-18T16:00:00","required_role":"Senior"}')

check_status "Create Shift 5 (Senior required)" "$RESPONSE" "201"
SHIFT5_ID=$(echo "$RESPONSE" | grep -o '"id":"[^"]*' | head -1 | sed 's/"id":"//')
echo "  Shift 5 ID: $SHIFT5_ID"

echo ""
echo "[12] Assigning Junior employee Joe to Senior-required Shift 5..."
RESPONSE=$(curl -s -X PUT "$BASE_URL/shifts/$SHIFT5_ID" \
  -H "Content-Type: application/json" \
  -d "{\"assigned_employee_id\":\"$JUNIOR_ID\"}")

echo "  Response: $RESPONSE"
check_error "Insufficient Role rejection" "$RESPONSE" "Insufficient Role"

# ────────────────────────────────────────────────────────────
echo ""
echo "══════════════════════════════════════════════════════"
echo " TEST 5: Time-Off Conflict"
echo "══════════════════════════════════════════════════════"

echo ""
echo "[13] Creating approved time-off for Max on 2024-01-18..."
RESPONSE=$(curl -s -w "\nHTTP_STATUS:%{http_code}" -X POST "$BASE_URL/time-off-requests" \
  -H "Content-Type: application/json" \
  -d "{\"employee_id\":\"$EMP_ID\",\"start_date\":\"2024-01-18\",\"end_date\":\"2024-01-18\",\"status\":\"Approved\"}")

check_status "Create Approved Time-Off" "$RESPONSE" "201"

echo ""
echo "[14] Assigning Shift 5 (Jan 18) to Max — who has approved time off that day..."
RESPONSE=$(curl -s -X PUT "$BASE_URL/shifts/$SHIFT5_ID" \
  -H "Content-Type: application/json" \
  -d "{\"assigned_employee_id\":\"$EMP_ID\"}")

echo "  Response: $RESPONSE"
check_error "Time Off Conflict rejection" "$RESPONSE" "Time Off Conflict"

# ────────────────────────────────────────────────────────────
echo ""
echo "══════════════════════════════════════════════════════"
echo " TEST 6: Rest Period Enforcement (< 11 h gap)"
echo "══════════════════════════════════════════════════════"

# Max already has: Shift 1 Mon 08:00–16:00 (8 h) + Shift 3 Tue 08:00–16:00 (8 h) = 16 h
# Shift 6: Mon 18:00–20:00 (2 h) — only 2 h rest after Shift 1 ends at 16:00 → violates 11 h rule
# Total would be 18 h → under 20 h cap, so cap check passes and rest-period check fires
echo ""
echo "[15] Creating Shift 6 — Mon 2024-01-15 18:00–20:00 (2 h, only 2 h rest after Shift 1)..."
RESPONSE=$(curl -s -w "\nHTTP_STATUS:%{http_code}" -X POST "$BASE_URL/shifts" \
  -H "Content-Type: application/json" \
  -d '{"start_time":"2024-01-15T18:00:00","end_time":"2024-01-15T20:00:00","required_role":"Senior"}')

check_status "Create Shift 6 (rest-period test)" "$RESPONSE" "201"
SHIFT6_ID=$(echo "$RESPONSE" | grep -o '"id":"[^"]*' | head -1 | sed 's/"id":"//')
echo "  Shift 6 ID: $SHIFT6_ID"

echo ""
echo "[16] Assigning Shift 6 to Max — only 2 h rest after Shift 1, violates 11 h rule..."
RESPONSE=$(curl -s -X PUT "$BASE_URL/shifts/$SHIFT6_ID" \
  -H "Content-Type: application/json" \
  -d "{\"assigned_employee_id\":\"$EMP_ID\"}")

echo "  Response: $RESPONSE"
check_error "Rest Period Violation rejection" "$RESPONSE" "Rest Period Violation"

# ────────────────────────────────────────────────────────────
echo ""
echo "══════════════════════════════════════════════════════"
echo " RESULTS"
echo "══════════════════════════════════════════════════════"
echo ""
echo "  Tests passed : $PASS"
echo "  Tests failed : $FAIL"
echo ""
if [ "$FAIL" -eq 0 ]; then
  echo "  ALL TESTS PASSED"
else
  echo "  SOME TESTS FAILED — see output above"
fi
echo ""
