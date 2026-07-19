/**
 * @fileoverview Crowd Intelligence Engine for FANSPHERE.
 *
 * Analyzes stadium and section occupancy in real-time, calculates density and
 * congestion scores using Gaussian probability distributions, predicts future
 * occupancy via linear regression, and generates prioritized alerts with
 * lifecycle-tracked recommended actions.
 *
 * @module crowdIntelligence
 * @author FANSPHERE Team
 */

// ---------------------------------------------------------------------------
// Module-Level Constants
// ---------------------------------------------------------------------------

/**
 * Maximum number of historical data points retained per section/stadium.
 * At 5-second tick intervals, 12 entries ≈ 1 minute of history.
 * @const {number}
 */
const MAX_HISTORY_LENGTH = 12;

/**
 * Duration (ms) marking the end of the "taking_action" lifecycle phase.
 * @const {number}
 */
const LIFECYCLE_ACTION_MS = 5000;

/**
 * Duration (ms) marking the end of the "resolving" lifecycle phase.
 * Also used as the denominator when calculating progress percentage.
 * @const {number}
 */
const LIFECYCLE_RESOLVING_MS = 20000;

/**
 * Duration (ms) marking the end of the "resolved" lifecycle phase.
 * @const {number}
 */
const LIFECYCLE_RESOLVED_MS = 25000;

/**
 * Duration (ms) marking the end of the "cooldown" lifecycle phase.
 * After this elapsed time the action is removed entirely.
 * @const {number}
 */
const LIFECYCLE_COOLDOWN_MS = 120000;

/**
 * Gate queue length that triggers a critical alert.
 * @const {number}
 */
const GATE_QUEUE_ALERT_THRESHOLD = 60;

/**
 * Congestion score above which a zone is classified as "Critical".
 * Lowered to 65 per operator requirements.
 * @const {number}
 */
const CRITICAL_CONGESTION_THRESHOLD = 65;

/**
 * Congestion score above which a zone is classified as "Congested".
 * @const {number}
 */
const CONGESTED_THRESHOLD = 50;

/**
 * Congestion score above which a zone is classified as "Busy".
 * @const {number}
 */
const BUSY_THRESHOLD = 35;

/**
 * Weight applied to the previous smoothed congestion value during
 * exponential moving average (EMA) temporal smoothing.
 * @const {number}
 */
const SMOOTHING_PREV_WEIGHT = 0.85;

/**
 * Weight applied to the new raw congestion sample during
 * exponential moving average (EMA) temporal smoothing.
 * @const {number}
 */
const SMOOTHING_NEW_WEIGHT = 0.15;

/**
 * Number of consecutive ticks a zone must exceed the critical threshold
 * before hysteresis confirms a "Critical" status.
 * @const {number}
 */
const HYSTERESIS_CRITICAL_TICKS = 3;

/**
 * Number of consecutive ticks a zone must exceed the congested threshold
 * before hysteresis confirms a "Congested" / "Full" status.
 * @const {number}
 */
const HYSTERESIS_CONGESTED_TICKS = 3;

/**
 * Number of consecutive ticks a zone must exceed the busy threshold
 * before hysteresis confirms a "Busy" status.
 * @const {number}
 */
const HYSTERESIS_BUSY_TICKS = 2;

/**
 * Maximum number of active incident alerts shown at any time.
 * @const {number}
 */
const MAX_ACTIVE_INCIDENTS = 6;

/**
 * Number of recent action-log entries included in every output payload.
 * @const {number}
 */
const ACTION_LOG_DISPLAY_COUNT = 5;

// --- Gaussian Distribution Parameters (mean, stddev) per occupancy band ---

/**
 * Mean congestion score for low-occupancy zones (< 60 %).
 * @const {number}
 */
const GAUSSIAN_LOW_MEAN = 12;

/**
 * Standard deviation of congestion for low-occupancy zones.
 * High base variance produces organic-looking jitter.
 * @const {number}
 */
const GAUSSIAN_LOW_STDDEV = 15;

/**
 * Mean congestion score for medium-occupancy zones (60 %–82 %).
 * @const {number}
 */
const GAUSSIAN_MID_MEAN = 45;

/**
 * Standard deviation of congestion for medium-occupancy zones.
 * Massive variance mimics large organic flow swings.
 * @const {number}
 */
const GAUSSIAN_MID_STDDEV = 30;

/**
 * Mean congestion score for high-occupancy zones (≥ 82 %).
 * @const {number}
 */
const GAUSSIAN_HIGH_MEAN = 88;

/**
 * Standard deviation of congestion for high-occupancy zones.
 * High peak amplitude creates realistic congestion spikes.
 * @const {number}
 */
const GAUSSIAN_HIGH_STDDEV = 25;

// --- Occupancy band boundaries ---

/** @const {number} Upper boundary for the low-occupancy Gaussian band. */
const OCCUPANCY_LOW_UPPER = 60;

/** @const {number} Upper boundary for the mid-occupancy Gaussian band. */
const OCCUPANCY_MID_UPPER = 82;

// --- Congestion modifiers ---

/** @const {number} Mean shift added to non-seating (concourse) zones. */
const CONCOURSE_MEAN_SHIFT = 25;

/** @const {number} Extra variance added to non-seating (concourse) zones. */
const CONCOURSE_VARIANCE_SHIFT = 15;

/** @const {number} Multiplier applied to seating-zone mean congestion. */
const SEATING_MEAN_FACTOR = 0.3;

/** @const {number} Multiplier applied to seating-zone variance. */
const SEATING_VARIANCE_FACTOR = 0.5;

/** @const {number} Multiplier applied to concourse-zone mean congestion. */
const CONCOURSE_MEAN_FACTOR = 1.2;

/** @const {number} Multiplier applied to concourse-zone variance. */
const CONCOURSE_VARIANCE_FACTOR = 1.3;

/** @const {number} Hard cap ceiling for congestion score. */
const CONGESTION_CEILING = 95;

/** @const {number} Minimum base when capping congestion. */
const CONGESTION_CAP_BASE = 90;

/** @const {number} Max random addition when capping congestion. */
const CONGESTION_CAP_JITTER = 5.8;

// --- Bottleneck detection ---

/** @const {number} Movement speed (m/s) below which a standstill is detected. */
const STANDSTILL_SPEED_THRESHOLD = 0.2;

/** @const {number} Occupancy % above which a standstill triggers concourse reclassification. */
const STANDSTILL_OCCUPANCY_THRESHOLD = 60;

// --- Net-flow scaling ---

/** @const {number} Divisor used when converting net entry/exit flow into a mean-congestion shift. */
const NET_FLOW_DIVISOR = 10;

/** @const {number} Multiplier applied to scaled net flow to compute the mean shift. */
const NET_FLOW_MULTIPLIER = 6;

// --- Gate alert scoring ---

/** @const {number} Multiplier applied to queue length to compute a gate-alert score. */
const GATE_ALERT_SCORE_MULTIPLIER = 3;

// --- Cluster scoring ---

/** @const {number} Score boost per additional section in a merged cluster. */
const CLUSTER_SCORE_BOOST_PER_SECTION = 10;

// --- Density classification boundaries ---

/** @const {number} */
const DENSITY_LOW_UPPER = 40;
/** @const {number} */
const DENSITY_MODERATE_UPPER = 70;
/** @const {number} */
const DENSITY_HIGH_UPPER = 90;

// --- Risk classification boundaries ---

/** @const {number} */
const RISK_LOW_UPPER = 30;
/** @const {number} */
const RISK_MEDIUM_UPPER = 60;
/** @const {number} */
const RISK_HIGH_UPPER = 80;

// --- Crowd-level classification boundaries ---

/** @const {number} */
const CROWD_LEVEL_1_UPPER = 20;
/** @const {number} */
const CROWD_LEVEL_2_UPPER = 40;
/** @const {number} */
const CROWD_LEVEL_3_UPPER = 60;
/** @const {number} */
const CROWD_LEVEL_4_UPPER = 80;

// --- Occupancy-based status fallback boundaries ---

/** @const {number} Occupancy % above which a zone is considered "Full" in the absence of hysteresis. */
const FULL_OCCUPANCY_THRESHOLD = 95;
/** @const {number} Occupancy % above which a zone is considered "Busy" in the absence of hysteresis. */
const BUSY_OCCUPANCY_THRESHOLD = 88;

// --- Prediction horizons (ms) ---

/** @const {number} Five-minute prediction horizon in milliseconds. */
const PREDICTION_5MIN_MS = 5 * 60 * 1000;

/** @const {number} Ten-minute prediction horizon in milliseconds. */
const PREDICTION_10MIN_MS = 10 * 60 * 1000;

// --- Cluster level computation ---

/** @const {number} Divisor used to compute a cluster level from a numeric section ID. */
const CLUSTER_LEVEL_DIVISOR = 100;

// ---------------------------------------------------------------------------
// Module-Level Utilities
// ---------------------------------------------------------------------------

/**
 * Generates a random sample from a Gaussian (normal) distribution using the
 * Box–Muller transform.
 *
 * The Box–Muller method converts two independent uniform random variables
 * (u, v ∈ (0, 1]) into a pair of independent standard-normal variables.
 * Only one of the pair is returned here.
 *
 * @param {number} mean   - The mean (μ) of the desired distribution.
 * @param {number} stddev - The standard deviation (σ) of the distribution.
 * @returns {number} A single random sample drawn from N(mean, stddev²).
 */
function gaussianSample(mean, stddev) {
  const u = 1 - Math.random(); // Shifted to (0, 1] to avoid log(0)
  const v = Math.random();
  return mean + stddev * Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

// ---------------------------------------------------------------------------
// Type Definitions
// ---------------------------------------------------------------------------

/**
 * A single section's data as mapped from the simulation state.
 *
 * @typedef {Object} SectionInput
 * @property {string}  id                  - Unique section identifier.
 * @property {string}  name                - Human-readable section name.
 * @property {number}  capacity            - Maximum seat count.
 * @property {number}  occupied            - Currently occupied seat count.
 * @property {number}  available           - Remaining available seats.
 * @property {number}  occupancyPercentage - Occupancy as a 0–100 percentage.
 * @property {number}  entryRate           - People entering per minute.
 * @property {number}  exitRate            - People leaving per minute.
 * @property {string}  movementSpeed       - Average pedestrian speed (m/s).
 * @property {string}  flowDirection       - Dominant flow direction label.
 * @property {number}  queueLength         - Queue length at entry (usually 0).
 */

/**
 * The full input payload passed into the intelligence engine.
 *
 * @typedef {Object} IntelligenceInput
 * @property {string}          timestamp - ISO-8601 timestamp of the tick.
 * @property {string}          phase     - Current simulation phase.
 * @property {Object}          stadium   - Aggregate stadium-level metrics.
 * @property {number}          stadium.capacity            - Total stadium capacity.
 * @property {number}          stadium.occupied            - Total occupied seats.
 * @property {number}          stadium.available           - Total available seats.
 * @property {number}          stadium.occupancyPercentage - Overall occupancy %.
 * @property {number}          stadium.entryRate           - Total entry flow.
 * @property {number}          stadium.exitRate            - Total exit flow.
 * @property {number}          stadium.totalMovementRate   - Combined entry + exit flow.
 * @property {SectionInput[]}  sections  - Per-section data.
 * @property {Object[]}        gates     - Entry and exit gate metrics.
 * @property {Object[]}        corridors - Corridor metrics (reserved).
 * @property {Object[]}        stairs    - Stairway metrics (reserved).
 * @property {Object[]}        exits     - Exit gate metrics.
 */

/**
 * A single alert or incident generated by the intelligence engine.
 *
 * @typedef {Object} CrowdAlert
 * @property {string}  severity          - 'Critical' | 'Resolving'.
 * @property {number}  [score]           - Numeric priority score (higher = more urgent).
 * @property {string}  location          - Human-readable location label.
 * @property {string}  message           - Alert description shown to operators.
 * @property {string}  [recommendedAction] - Suggested corrective action.
 * @property {string}  [actionId]        - Machine-readable action identifier.
 * @property {string}  [actionTarget]    - Comma-separated section targets.
 * @property {string}  [aiExplanation]   - AI-generated rationale for the alert.
 * @property {Object}  [actionImpact]    - Estimated impact of the recommended action.
 * @property {string}  [lifecyclePhase]  - Current lifecycle phase (resolving alerts only).
 * @property {number}  [progress]        - Lifecycle progress 0–100 (resolving alerts only).
 */

/**
 * The complete output payload returned by {@link CrowdIntelligenceEngine#process}.
 *
 * @typedef {Object} IntelligenceOutput
 * @property {Object}        stadiumSummary                    - Aggregate stadium metrics.
 * @property {number}        stadiumSummary.occupancyPercentage - Overall occupancy %.
 * @property {string}        stadiumSummary.overallDensity      - 'Low' | 'Moderate' | 'High' | 'Critical'.
 * @property {string}        stadiumSummary.overallRisk         - 'Low' | 'Medium' | 'High' | 'Critical'.
 * @property {Object[]}      sections        - Per-section analysis results.
 * @property {CrowdAlert[]}  alerts          - Prioritized list of active alerts.
 * @property {Object[]}      recommendedRoutes - Suggested re-routing (reserved).
 * @property {Object[]}      actionLog       - Recent resolved-action log entries.
 */

/**
 * Tracks per-zone hysteresis counters and the last smoothed congestion score.
 *
 * @typedef {Object} ZoneStateTracker
 * @property {number} critical  - Consecutive ticks above {@link CRITICAL_CONGESTION_THRESHOLD}.
 * @property {number} congested - Consecutive ticks above {@link CONGESTED_THRESHOLD}.
 * @property {number} busy      - Consecutive ticks above {@link BUSY_THRESHOLD}.
 * @property {number} lastScore - Last EMA-smoothed congestion score.
 */

// ---------------------------------------------------------------------------
// Main Class
// ---------------------------------------------------------------------------

/**
 * Real-time crowd intelligence engine for stadium operations.
 *
 * Accepts raw simulation state each tick, maintains a rolling history window,
 * computes per-section congestion via Gaussian probability distributions with
 * temporal smoothing and hysteresis, generates prioritized alerts, and tracks
 * corrective-action lifecycles through to resolution.
 *
 * @class
 */
class CrowdIntelligenceEngine {
  /**
   * Creates a new CrowdIntelligenceEngine with empty history and no active actions.
   */
  constructor() {
    /**
     * Rolling history of occupancy data points used for trend prediction.
     * @type {{ sections: Object.<string, Array<{time: number, val: number}>>, stadium: Array<{time: number, val: number}> }}
     */
    this.history = {
      sections: {}, // id -> array of occupancy rates { time, rate }
      stadium: [], // array of overall occupancy rates { time, rate }
    };

    /**
     * Maximum number of data points to retain per history series.
     * At 5-second intervals, this equals ~1 minute of data.
     * @type {number}
     */
    this.maxHistoryLength = MAX_HISTORY_LENGTH;

    /**
     * Chronological log of resolved corrective actions.
     * @type {Array<{time: string, action: string, location: string, status: string}>}
     */
    this.actionLog = [];

    /**
     * Map of currently active corrective actions, keyed by location label.
     * Each value tracks actionId, startTime, phase, progress, and logged flag.
     * @type {Map<string, Object>}
     */
    this.activeActions = new Map(); // tracking lifecycle

    /**
     * Per-zone hysteresis state for smoothing status transitions.
     * @type {Map<string, ZoneStateTracker>}
     */
    this.zoneStateHistory = new Map(); // tracking hysteresis
  }

  /**
   * Main entry point: processes one simulation tick and returns the full
   * intelligence output payload.
   *
   * 1. Advances all active-action lifecycles.
   * 2. Maps raw simulation state into a normalized input structure.
   * 3. Runs the analysis engine and returns the result.
   *
   * @param {Object} simulationState - The raw simulation state for this tick.
   * @returns {IntelligenceOutput} The complete intelligence analysis result.
   */
  process(simulationState) {
    const timestamp = new Date().toISOString();

    // Update Lifecycles
    this._updateLifecycles(simulationState);

    // Map input data
    const inputData = this._mapSimulationStateToInput(simulationState, timestamp);

    // Run Engine Analysis
    const output = this._generateIntelligence(inputData);

    return output;
  }

  /**
   * Advances the lifecycle phase of every active corrective action based on
   * elapsed time since the action was initiated.
   *
   * Lifecycle phases (in order):
   *   1. **taking_action** (0 → {@link LIFECYCLE_ACTION_MS} ms)
   *   2. **resolving**     ({@link LIFECYCLE_ACTION_MS} → {@link LIFECYCLE_RESOLVING_MS} ms)
   *   3. **resolved**      ({@link LIFECYCLE_RESOLVING_MS} → {@link LIFECYCLE_RESOLVED_MS} ms) — logged once
   *   4. **cooldown**      ({@link LIFECYCLE_RESOLVED_MS} → {@link LIFECYCLE_COOLDOWN_MS} ms)
   *   5. Removed from the map after cooldown expires.
   *
   * If the simulation context exposes an `applyLifecycleModifiers` callback,
   * it is invoked with the current action map so the simulation can interpolate
   * crowd metrics accordingly.
   *
   * @param {Object} simContext - The simulation state, optionally implementing
   *   `applyLifecycleModifiers(activeActions)`.
   * @returns {void}
   * @private
   */
  _updateLifecycles(simContext) {
    const now = Date.now();
    for (const [locationId, action] of this.activeActions.entries()) {
      const elapsedMs = now - action.startTime;

      if (elapsedMs < LIFECYCLE_ACTION_MS) {
        action.phase = 'taking_action';
        action.progress = Math.floor((elapsedMs / LIFECYCLE_RESOLVING_MS) * 100);
      } else if (elapsedMs < LIFECYCLE_RESOLVING_MS) {
        action.phase = 'resolving';
        action.progress = Math.floor((elapsedMs / LIFECYCLE_RESOLVING_MS) * 100);
      } else if (elapsedMs < LIFECYCLE_RESOLVED_MS) {
        action.phase = 'resolved';
        action.progress = 100;
        if (!action.logged) {
          const actionNames = {
            redirectCrowd: 'Redirect Crowd',
            openGate: 'Open Additional Gate',
            closeGate: 'Temporarily Close Gate',
            rerouteTraffic: 'Reroute Traffic',
          };
          this.actionLog.push({
            time: new Date().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            }),
            action: actionNames[action.actionId] || action.actionId,
            location: locationId,
            status: 'Resolved',
          });
          action.logged = true;
        }
      } else if (elapsedMs < LIFECYCLE_COOLDOWN_MS) {
        action.phase = 'cooldown';
      } else {
        this.activeActions.delete(locationId);
      }
    }

    // Push lifecycle states to simulation for interpolation
    if (simContext && typeof simContext.applyLifecycleModifiers === 'function') {
      simContext.applyLifecycleModifiers(this.activeActions);
    }
  }

  /**
   * Transforms the raw simulation state into the normalized
   * {@link IntelligenceInput} structure consumed by the analysis engine.
   *
   * Aggregates per-section capacities and occupancies into stadium-level
   * totals, and normalizes entry/exit gate data into a unified gate list.
   *
   * @param {Object} sim       - The raw simulation state object.
   * @param {string} timestamp - ISO-8601 timestamp for this tick.
   * @returns {IntelligenceInput} The normalized input payload.
   * @private
   */
  _mapSimulationStateToInput(sim, timestamp) {
    // Stadium total
    let totalCapacity = 0;
    let totalOccupied = 0;
    let entryFlow = 0;
    let exitFlow = 0;

    const sections = [];
    sim.sections.forEach((section) => {
      totalCapacity += section.capacity;
      totalOccupied += section.occupiedSeats;

      sections.push({
        id: section.id,
        name: section.name,
        capacity: section.capacity,
        occupied: section.occupiedSeats,
        available: section.capacity - section.occupiedSeats,
        occupancyPercentage:
          section.capacity > 0 ? (section.occupiedSeats / section.capacity) * 100 : 0,
        entryRate: section.peopleEnteringPerMin || 0,
        exitRate: section.peopleLeavingPerMin || 0,
        movementSpeed: section.movementSpeed || '1.4',
        flowDirection: section.flowDirection || 'Static',
        queueLength: 0, // Sections usually don't have queues in this sim scale
      });
    });

    const gates = [];
    sim.entryGates.forEach((gate) => {
      entryFlow += gate.occupancy;
      gates.push({
        id: gate.id,
        type: 'Entry',
        capacityPerMinute: gate.capacity,
        currentFlow: gate.occupancy,
        queueLength: gate.queueLength,
        estimatedWaitTime: gate.waitTime,
      });
    });

    const exits = [];
    sim.exitGates.forEach((gate) => {
      exitFlow += gate.occupancy;
      exits.push({
        id: gate.id,
        queueLength: gate.queueLength,
        currentFlow: gate.occupancy,
      });
      gates.push({
        id: gate.id,
        type: 'Exit',
        capacityPerMinute: gate.capacity,
        currentFlow: gate.occupancy,
        queueLength: gate.queueLength,
        estimatedWaitTime: gate.waitTime,
      });
    });

    return {
      timestamp,
      phase: sim.phase,
      stadium: {
        id: 'metlife-stadium',
        name: 'VENUIX Stadium',
        capacity: totalCapacity,
        occupied: totalOccupied,
        available: totalCapacity - totalOccupied,
        occupancyPercentage: totalCapacity > 0 ? (totalOccupied / totalCapacity) * 100 : 0,
        entryRate: entryFlow,
        exitRate: exitFlow,
        totalMovementRate: entryFlow + exitFlow,
      },
      sections,
      gates,
      corridors: [], // Not supported natively in sim, omitting
      stairs: [], // Not supported natively in sim, omitting
      exits,
    };
  }

  /**
   * Core analysis engine. For each section it:
   *
   * 1. **Selects a Gaussian band** – picks (mean, stddev) parameters based on
   *    which occupancy bracket the section falls into (low / mid / high).
   * 2. **Applies modifiers** – shifts mean and variance based on net flow
   *    (entry − exit), zone type (seating vs. concourse), and bottleneck
   *    conditions (standstill detection).
   * 3. **Samples congestion** – draws a random value from the parameterised
   *    Gaussian distribution via Box–Muller, then soft-caps at a ceiling.
   * 4. **Smooths temporally** – applies an exponential moving average (EMA)
   *    to prevent flickering between ticks.
   * 5. **Applies hysteresis** – requires several consecutive ticks above a
   *    threshold before promoting a zone to a higher severity status.
   * 6. **Generates alerts** – clusters multi-section incidents by level and
   *    merges gate queue alerts, then caps at {@link MAX_ACTIVE_INCIDENTS}.
   *
   * @param {IntelligenceInput} input - Normalized input from the current tick.
   * @returns {IntelligenceOutput} The full analysis output payload.
   * @private
   */
  _generateIntelligence(input) {
    /** @type {IntelligenceOutput} */
    const output = {
      stadiumSummary: {},
      sections: [],
      alerts: [],
      recommendedRoutes: [],
      actionLog: this.actionLog.slice(-ACTION_LOG_DISPLAY_COUNT), // Send most recent entries
    };

    /** @type {CrowdAlert[]} Alerts for actions already in progress. */
    const resolvingAlerts = [];
    /** @type {CrowdAlert[]} Newly generated alerts for this tick. */
    const newAlerts = [];

    const now = Date.now();

    // Overall Stadium Processing
    const overallDensity = this._classifyDensity(input.stadium.occupancyPercentage);

    // Save history for predictions
    this.history.stadium.push({ time: now, val: input.stadium.occupancyPercentage });
    if (this.history.stadium.length > this.maxHistoryLength) this.history.stadium.shift();

    /** Accumulator for computing the mean congestion score across all sections. */
    let avgStadiumScore = 0;

    // ----- Per-Section Processing -----
    input.sections.forEach((sec) => {
      // Maintain rolling history for this section
      if (!this.history.sections[sec.id]) this.history.sections[sec.id] = [];
      const history = this.history.sections[sec.id];
      history.push({ time: now, val: sec.occupancyPercentage });
      if (history.length > this.maxHistoryLength) history.shift();

      // Decouple Occupancy and Congestion
      const occupancyPercentage = sec.occupancyPercentage;

      // Congestion is based on movement restriction
      const speedRaw = parseFloat(sec.movementSpeed);
      let isSeating = sec.id.startsWith('sec-');

      // Dynamic bottleneck override: If traffic is at a standstill with high
      // occupancy, treat it as a congested concourse rather than seating.
      if (speedRaw < STANDSTILL_SPEED_THRESHOLD && occupancyPercentage > STANDSTILL_OCCUPANCY_THRESHOLD) {
        isSeating = false;
      }

      // --- Step 1: Select Gaussian parameters based on occupancy band ---
      // Low occupancy  → low mean, moderate variance (mostly comfortable).
      // Mid occupancy  → elevated mean, massive variance (organic flow swings).
      // High occupancy → high mean, high peak amplitude (frequent spikes).
      let meanCongestion = 0;
      let variance = 0;

      if (occupancyPercentage < OCCUPANCY_LOW_UPPER) {
        meanCongestion = GAUSSIAN_LOW_MEAN;
        variance = GAUSSIAN_LOW_STDDEV; // High base variance
      } else if (occupancyPercentage < OCCUPANCY_MID_UPPER) {
        meanCongestion = GAUSSIAN_MID_MEAN;
        variance = GAUSSIAN_MID_STDDEV; // Massive variance (huge swings mimicking organic flow)
      } else {
        meanCongestion = GAUSSIAN_HIGH_MEAN;
        variance = GAUSSIAN_HIGH_STDDEV; // High peak amplitude
      }

      // --- Step 2: Apply net-flow and zone-type modifiers ---

      // Shift distribution mean based on bottlenecks: net inflow increases
      // congestion, net outflow decreases it.
      const netFlow = sec.entryRate - sec.exitRate;
      meanCongestion += (netFlow / NET_FLOW_DIVISOR) * NET_FLOW_MULTIPLIER;

      // Global chaos modifiers: apply aggressive distribution shifts to any
      // active non-seating zone, regardless of phase.
      if (!isSeating) {
        meanCongestion += CONCOURSE_MEAN_SHIFT;
        variance += CONCOURSE_VARIANCE_SHIFT; // Chaotic variance applies in pre, during, and post match equally
      }

      // Scale mean/variance differently for seating vs. concourse zones.
      // Seating areas are inherently calmer; concourses amplify congestion.
      if (isSeating) {
        meanCongestion *= SEATING_MEAN_FACTOR;
        variance *= SEATING_VARIANCE_FACTOR;
      } else {
        meanCongestion *= CONCOURSE_MEAN_FACTOR;
        variance *= CONCOURSE_VARIANCE_FACTOR;
      }

      // --- Step 3: Sample from the Gaussian distribution ---
      let finalCongestion = gaussianSample(meanCongestion, variance);

      // Organic ceiling: soft-cap extreme outliers to keep values realistic.
      if (finalCongestion > CONGESTION_CEILING) {
        finalCongestion = CONGESTION_CAP_BASE + Math.random() * CONGESTION_CAP_JITTER;
      }

      const rawTarget = Math.max(0, finalCongestion);

      // --- Step 4: Hysteresis tracking & temporal smoothing (EMA) ---
      // Retrieve or initialise the zone's hysteresis tracker.
      const stateTracker = this.zoneStateHistory.get(sec.id) || {
        critical: 0,
        congested: 0,
        busy: 0,
        lastScore: rawTarget,
      };

      // Smooth out the probability curve so congestion "stays" and breathes
      // instead of flickering between ticks.
      const congestionScore = stateTracker.lastScore * SMOOTHING_PREV_WEIGHT + rawTarget * SMOOTHING_NEW_WEIGHT;
      stateTracker.lastScore = congestionScore;

      avgStadiumScore += congestionScore;

      // Increment or reset consecutive-tick counters for each threshold.
      if (congestionScore > CRITICAL_CONGESTION_THRESHOLD) stateTracker.critical++;
      else stateTracker.critical = 0;
      if (congestionScore > CONGESTED_THRESHOLD) stateTracker.congested++;
      else stateTracker.congested = 0;
      if (congestionScore > BUSY_THRESHOLD) stateTracker.busy++;
      else stateTracker.busy = 0;

      this.zoneStateHistory.set(sec.id, stateTracker);

      // --- Step 5: Determine status with hysteresis ---
      // Instant critical if severely over threshold; otherwise require N
      // consecutive ticks to prevent rapid status flicker.
      let status = 'Comfortable';

      if (congestionScore > CRITICAL_CONGESTION_THRESHOLD) {
        status = 'Critical';
      } else if (stateTracker.critical >= HYSTERESIS_CRITICAL_TICKS) {
        status = 'Critical';
      } else if (stateTracker.congested >= HYSTERESIS_CONGESTED_TICKS) {
        status = isSeating ? 'Full' : 'Congested';
      } else if (stateTracker.busy >= HYSTERESIS_BUSY_TICKS) {
        status = 'Busy';
      } else if (occupancyPercentage > FULL_OCCUPANCY_THRESHOLD) {
        status = 'Full';
      } else if (occupancyPercentage > BUSY_OCCUPANCY_THRESHOLD) {
        status = 'Busy';
      }

      const riskLevel =
        status === 'Critical'
          ? 'Critical'
          : status === 'Congested'
            ? 'High'
            : status === 'Full'
              ? 'Medium'
              : status === 'Busy'
                ? 'Medium'
                : 'Low';

      // Linear Regression Prediction (simplified)
      const pred5 = this._predict(history, PREDICTION_5MIN_MS);
      const pred10 = this._predict(history, PREDICTION_10MIN_MS);

      const recommendedAction = 'No action required.';
      const actionId = null;
      const aiExplanation = 'Normal crowd flow.';
      const actionImpact = null;

      const locationKey = `Section ${sec.id}`;
      const activeAction = this.activeActions.get(locationKey);

      // --- Step 6: Collect alerts ---
      // If the section is Critical, either attach to an existing resolving
      // action or queue a new raw incident for clustering.
      if (status === 'Critical') {
        if (activeAction && activeAction.phase !== 'cooldown') {
          resolvingAlerts.push(this._buildResolvingAlert(locationKey, activeAction));
        } else {
          // Push to raw sections list for clustering
          if (!this._rawIncidents) this._rawIncidents = [];
          this._rawIncidents.push({
            type: 'section',
            id: sec.id,
            score: congestionScore,
            speedRaw: speedRaw,
            locationKey: locationKey,
            actionId: 'redirectCrowd',
          });
        }
      } else if (activeAction && activeAction.phase !== 'cooldown') {
        // Keep displaying resolving UI even if metrics dropped below critical
        resolvingAlerts.push(this._buildResolvingAlert(locationKey, activeAction));
      }

      output.sections.push({
        id: sec.id,
        displayName: sec.name || sec.id,
        occupancyPercentage,
        congestionPercentage: congestionScore,
        crowdStatus: status,
        enteringPerMin: sec.entryRate,
        leavingPerMin: sec.exitRate,
        movementSpeed: sec.movementSpeed,
        movementDirection: sec.flowDirection,
        riskLevel,
      });
    });

    avgStadiumScore = input.sections.length > 0 ? avgStadiumScore / input.sections.length : 0;

    // ----- Gate Analysis for Alerts -----
    input.gates.forEach((gate) => {
      const locationKey = `${gate.type} Gate ${gate.id}`;
      const activeAction = this.activeActions.get(locationKey);

      if (activeAction && activeAction.phase !== 'cooldown') {
        resolvingAlerts.push(this._buildGateResolvingAlert(locationKey, activeAction));
      } else if (gate.queueLength > GATE_QUEUE_ALERT_THRESHOLD) {
        const formattedWait = this._formatWaitTime(gate.estimatedWaitTime);
        const formattedQueue = isNaN(gate.queueLength)
          ? '—'
          : `${Math.round(gate.queueLength)} people`;

        newAlerts.push({
          severity: 'Critical',
          score: gate.queueLength * GATE_ALERT_SCORE_MULTIPLIER,
          location: locationKey,
          message: `Queue length critical (${formattedQueue}). Wait time: ~${formattedWait}.`,
          recommendedAction: 'Open additional gate or route visitors to another gate.',
          actionId: 'openGate',
          aiExplanation: `Queue at ${gate.type} Gate ${gate.id} is unsafely long. Opening an additional gate is expected to reduce wait times by 40%.`,
          actionImpact: { queueReduction: '40%', travelTimeReduction: '5 min' },
        });
      }
    });

    // ----- Merge clustered section incidents -----
    if (this._rawIncidents && this._rawIncidents.length > 0) {
      const mergedIncidents = this._clusterIncidents(this._rawIncidents);

      mergedIncidents.forEach((data, key) => {
        const formatSpeed = (val) => (isNaN(val) ? '—' : `${parseFloat(val).toFixed(2)} m/s`);
        let explanation = `Crowd congestion developing in ${key}. Movement speed dropped to ${formatSpeed(data.minSpeed)}.`;
        if (data.count > 1) {
          explanation = `Widespread congestion across ${data.count} sections in ${key}. Movement speed dropped to ${formatSpeed(data.minSpeed)}.`;
        }

        newAlerts.push({
          severity: 'Critical',
          score: data.maxScore + data.count * CLUSTER_SCORE_BOOST_PER_SECTION, // Boost score if multi-section
          location: key,
          message: `Critical congestion detected in ${key}.`,
          recommendedAction: 'Redirect spectators to alternate levels.',
          actionId: 'redirectCrowd',
          actionTarget: data.ids.map((id) => `Section ${id}`).join(','), // target all clustered sections
          aiExplanation: explanation,
          actionImpact: { congestionReduction: '35%', flowImprovement: '1.0 m/s' },
        });
      });

      this._rawIncidents = []; // Reset
    }

    // Limit active incidents to top N by severity score
    newAlerts.sort((a, b) => b.score - a.score);
    output.alerts = [...resolvingAlerts, ...newAlerts].slice(0, MAX_ACTIVE_INCIDENTS);

    output.stadiumSummary = {
      occupancyPercentage: input.stadium.occupancyPercentage,
      overallDensity,
      overallRisk: this._classifyRisk(avgStadiumScore),
    };

    return output;
  }

  /**
   * Builds a resolving-phase alert object for a section that has an active
   * corrective action in progress.
   *
   * @param {string} locationKey  - Human-readable location label (e.g. "Section sec-101").
   * @param {Object} activeAction - The active action object from {@link activeActions}.
   * @returns {CrowdAlert} A resolving alert suitable for inclusion in the output.
   * @private
   */
  _buildResolvingAlert(locationKey, activeAction) {
    let msg = 'Monitoring crowd movement...';
    if (activeAction.phase === 'taking_action')
      msg = 'Deploying staff and redirecting spectators...';
    if (activeAction.phase === 'resolving')
      msg = 'Opening alternate routes. Crowd conditions improving...';
    if (activeAction.phase === 'resolved') msg = 'Issue resolved successfully.';

    return {
      severity: 'Resolving',
      location: locationKey,
      message: msg,
      lifecyclePhase: activeAction.phase,
      progress: activeAction.progress,
    };
  }

  /**
   * Builds a resolving-phase alert object for a gate that has an active
   * corrective action in progress.
   *
   * @param {string} locationKey  - Human-readable gate label (e.g. "Entry Gate G1").
   * @param {Object} activeAction - The active action object from {@link activeActions}.
   * @returns {CrowdAlert} A resolving alert suitable for inclusion in the output.
   * @private
   */
  _buildGateResolvingAlert(locationKey, activeAction) {
    let msg = 'Monitoring crowd movement...';
    if (activeAction.phase === 'taking_action') msg = 'Deploying staff to manage queue...';
    if (activeAction.phase === 'resolving') msg = 'Queue is reducing. Directing attendees...';
    if (activeAction.phase === 'resolved') msg = 'Gate queue issue resolved.';

    return {
      severity: 'Resolving',
      location: locationKey,
      message: msg,
      lifecyclePhase: activeAction.phase,
      progress: activeAction.progress,
    };
  }

  /**
   * Formats an estimated wait time (in fractional minutes) into a
   * human-readable string like "2 min 30 sec" or "45 sec".
   *
   * @param {number|null|undefined} estimatedWaitTime - Wait time in minutes.
   * @returns {string} Formatted wait time, or '—' if the input is invalid.
   * @private
   */
  _formatWaitTime(estimatedWaitTime) {
    if (estimatedWaitTime === null || estimatedWaitTime === undefined || isNaN(estimatedWaitTime)) {
      return '—';
    }
    const totalSeconds = Math.round(estimatedWaitTime * 60);
    const min = Math.floor(totalSeconds / 60);
    const sec = totalSeconds % 60;
    return min > 0 ? `${min} min ${sec} sec` : `${sec} sec`;
  }

  /**
   * Groups raw section incidents into geographic clusters based on the
   * numeric level derived from each section ID.
   *
   * For example, sections "sec-101" and "sec-142" both map to "Level 100 Area"
   * and are merged into a single cluster. This reduces alert noise when
   * multiple adjacent sections are simultaneously congested.
   *
   * @param {Object[]} rawIncidents - Array of raw incident objects.
   * @returns {Map<string, {count: number, ids: string[], maxScore: number, minSpeed: number, location: string, actionTarget: string}>}
   *   A map keyed by cluster label with merged incident data.
   * @private
   */
  _clusterIncidents(rawIncidents) {
    const mergedIncidents = new Map();
    rawIncidents.forEach((inc) => {
      // Identify general zone area by stripping non-digits
      const level = Math.floor(parseInt(inc.id.replace(/\D/g, '')) / CLUSTER_LEVEL_DIVISOR) * CLUSTER_LEVEL_DIVISOR;
      const clusterKey = isNaN(level) ? 'Concourse Area' : `Level ${level} Area`;

      if (!mergedIncidents.has(clusterKey)) {
        mergedIncidents.set(clusterKey, {
          count: 1,
          ids: [inc.id],
          maxScore: inc.score,
          minSpeed: inc.speedRaw,
          location: clusterKey,
          actionTarget: `Section ${inc.id}`, // target the first one found
        });
      } else {
        const existing = mergedIncidents.get(clusterKey);
        existing.count++;
        existing.ids.push(inc.id);
        existing.maxScore = Math.max(existing.maxScore, inc.score);
        existing.minSpeed = Math.min(existing.minSpeed, inc.speedRaw);
      }
    });
    return mergedIncidents;
  }

  /**
   * Classifies an occupancy percentage into a human-readable density label.
   *
   * | Range     | Label      |
   * |-----------|------------|
   * | 0–40 %    | Low        |
   * | 41–70 %   | Moderate   |
   * | 71–90 %   | High       |
   * | 91–100 %  | Critical   |
   *
   * @param {number} percentage - Occupancy as a 0–100 value.
   * @returns {'Low'|'Moderate'|'High'|'Critical'} The density classification.
   * @private
   */
  _classifyDensity(percentage) {
    if (percentage <= DENSITY_LOW_UPPER) return 'Low';
    if (percentage <= DENSITY_MODERATE_UPPER) return 'Moderate';
    if (percentage <= DENSITY_HIGH_UPPER) return 'High';
    return 'Critical';
  }

  /**
   * Maps an occupancy percentage to an integer crowd level (1–5).
   *
   * | Range     | Level |
   * |-----------|-------|
   * | 0–20 %    | 1     |
   * | 21–40 %   | 2     |
   * | 41–60 %   | 3     |
   * | 61–80 %   | 4     |
   * | 81–100 %  | 5     |
   *
   * @param {number} percentage - Occupancy as a 0–100 value.
   * @returns {1|2|3|4|5} Integer crowd level.
   * @private
   */
  _calculateCrowdLevel(percentage) {
    if (percentage <= CROWD_LEVEL_1_UPPER) return 1;
    if (percentage <= CROWD_LEVEL_2_UPPER) return 2;
    if (percentage <= CROWD_LEVEL_3_UPPER) return 3;
    if (percentage <= CROWD_LEVEL_4_UPPER) return 4;
    return 5;
  }

  /**
   * Classifies a congestion score into a risk label used for the stadium
   * summary.
   *
   * | Range     | Risk     |
   * |-----------|----------|
   * | 0–29      | Low      |
   * | 30–60     | Medium   |
   * | 61–80     | High     |
   * | 81+       | Critical |
   *
   * @param {number} score - Average congestion score across all sections.
   * @returns {'Low'|'Medium'|'High'|'Critical'} The risk classification.
   * @private
   */
  _classifyRisk(score) {
    if (score < RISK_LOW_UPPER) return 'Low';
    if (score <= RISK_MEDIUM_UPPER) return 'Medium';
    if (score <= RISK_HIGH_UPPER) return 'High';
    return 'Critical';
  }

  /**
   * Predicts a future occupancy percentage using simple two-point linear
   * regression over the rolling history window.
   *
   * The algorithm computes the rate of change between the first and last
   * history entries, then extrapolates forward by `futureMs` milliseconds.
   * The result is clamped to the [0, 100] range.
   *
   * This is intentionally simplistic — with only ~12 data points spanning
   * ~1 minute, more complex models (polynomial, ARIMA) would overfit.
   *
   * @param {Array<{time: number, val: number}>} history - Rolling occupancy history.
   * @param {number} futureMs - How far into the future to predict (milliseconds).
   * @returns {number} Predicted occupancy percentage, clamped to [0, 100].
   * @private
   */
  _predict(history, futureMs) {
    if (history.length < 2) return history.length > 0 ? history[0].val : 0;

    const first = history[0];
    const last = history[history.length - 1];
    const timeDelta = last.time - first.time;
    if (timeDelta === 0) return last.val;

    // Rate of change per millisecond
    const rate = (last.val - first.val) / timeDelta;
    const prediction = last.val + rate * futureMs;

    return Math.max(0, Math.min(100, prediction)); // Clamp to 0-100
  }

  /**
   * Initiates a corrective action for a specific location and immediately
   * runs one lifecycle tick to set the initial phase.
   *
   * @param {Object} simContext - The simulation state (passed through to
   *   {@link _updateLifecycles} for modifier application).
   * @param {string} actionId  - Machine-readable action identifier
   *   (e.g. 'redirectCrowd', 'openGate').
   * @param {string} locationId - Human-readable location label
   *   (e.g. "Section sec-101", "Entry Gate G1").
   * @returns {void}
   */
  executeAction(simContext, actionId, locationId) {
    const now = Date.now();
    this.activeActions.set(locationId, {
      actionId,
      startTime: now,
      phase: 'taking_action',
      logged: false,
    });

    // Immediately apply first state tick
    this._updateLifecycles(simContext);
  }
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

// Attach to window for direct browser script-tag usage
if (typeof window !== 'undefined') {
  window.CrowdIntelligenceEngine = CrowdIntelligenceEngine;
}

// CommonJS / Node.js module export
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { CrowdIntelligenceEngine };
}

// ES module export
export { CrowdIntelligenceEngine };
