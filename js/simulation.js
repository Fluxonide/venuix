/**
 * @fileoverview High-Fidelity Stadium Crowd Simulation Engine.
 *
 * Implements an event-driven, conservation-based model for simulating
 * crowd flow through a stadium across three match phases (pre_match,
 * during_match, post_match). The engine manages entry/exit gates,
 * seating sections, and luxury suites, updating all metrics on a
 * configurable tick interval.
 *
 * @module simulation
 * @author FANSPHERE Team
 */

// ──────────────────────────────────────────────
//  Simulation Constants
// ──────────────────────────────────────────────

/**
 * Real-world milliseconds between each simulation tick.
 * At 5 000 ms the engine fires roughly 12 ticks per minute.
 * @const {number}
 */
const TICK_RATE_MS = 5000;

/**
 * How many simulation-minutes each real-world tick represents.
 * With a 5 s tick this yields 15 simulated seconds per tick,
 * making the crowd fill / drain at a watchable pace.
 * @const {number}
 */
const SIM_SPEED_MULTIPLIER = 3;

// --- Arrival / Capacity Rates ------------------------------------------------

/**
 * Minimum fraction of gate capacity used when computing bursty arrivals
 * during the pre-match phase (0.8 = 80 %).
 * @const {number}
 */
const ARRIVAL_RATE_MIN = 0.8;

/**
 * Width of the random band added on top of {@link ARRIVAL_RATE_MIN}.
 * Effective arrival rate ∈ [ARRIVAL_RATE_MIN, ARRIVAL_RATE_MIN + ARRIVAL_RATE_RANGE].
 * @const {number}
 */
const ARRIVAL_RATE_RANGE = 0.6;

/**
 * Queue-to-capacity ratio above which a gate is flagged as "congested".
 * @const {number}
 */
const GATE_CONGESTION_THRESHOLD = 0.8;

/**
 * Gate density is normalised so that a queue equal to this multiple of
 * gate capacity maps to 1.0 (100 %).
 * @const {number}
 */
const GATE_DENSITY_CAPACITY_FACTOR = 2;

// --- During-Match Phase – Section Occupancy Fast-Forward ---------------------

/**
 * Lower bound of the target occupancy fraction when fast-forwarding
 * sections at the start of the during_match phase (90 %).
 * @const {number}
 */
const TARGET_OCCUPANCY_MIN = 0.9;

/**
 * Random range added to {@link TARGET_OCCUPANCY_MIN} when fast-forwarding
 * (up to +5 %, giving a ceiling of 95 %).
 * @const {number}
 */
const TARGET_OCCUPANCY_RANGE = 0.05;

/**
 * Maximum number of sections that can be seeded with an immediate incident
 * when the during_match phase begins.
 * @const {number}
 */
const INITIAL_INCIDENT_CAP = 4;

/**
 * Probability that any single section is seeded with an initial incident
 * when entering the during_match phase.
 * @const {number}
 */
const INITIAL_INCIDENT_PROBABILITY = 0.05;

/**
 * Base ticks for an initial incident seeded at phase start.
 * @const {number}
 */
const INITIAL_INCIDENT_TICKS_BASE = 20;

/**
 * Random range added to {@link INITIAL_INCIDENT_TICKS_BASE}.
 * @const {number}
 */
const INITIAL_INCIDENT_TICKS_RANGE = 20;

// --- During-Match Phase – Ongoing Incidents ----------------------------------

/**
 * Per-tick probability that a section spawns a new crowd incident
 * during the match (0.2 %).
 * @const {number}
 */
const INCIDENT_PROBABILITY = 0.002;

/**
 * Minimum duration (in ticks) of an organically spawned incident.
 * @const {number}
 */
const INCIDENT_DURATION_MIN = 12;

/**
 * Random range added to {@link INCIDENT_DURATION_MIN} for incident
 * duration (max = INCIDENT_DURATION_MIN + INCIDENT_DURATION_RANGE − 1).
 * @const {number}
 */
const INCIDENT_DURATION_RANGE = 15;

/**
 * Probability that a non-incident section experiences a temporary
 * "busy" spike during the match (8 %).
 * @const {number}
 */
const BUSY_SPIKE_PROBABILITY = 0.08;

// --- During-Match Phase – Heatmap Density ------------------------------------

/**
 * Lower bound of crowd density (fraction, 0–1) displayed on the heatmap
 * when a section has an active incident (80 %).
 * @const {number}
 */
const INCIDENT_DENSITY_MIN = 0.8;

/**
 * Random range added to {@link INCIDENT_DENSITY_MIN} (up to +20 %).
 * @const {number}
 */
const INCIDENT_DENSITY_RANGE = 0.2;

/**
 * Lower bound of crowd density when a section is calm during the match (5 %).
 * @const {number}
 */
const CALM_DENSITY_MIN = 0.05;

/**
 * Random range added to {@link CALM_DENSITY_MIN} (up to +10 %).
 * @const {number}
 */
const CALM_DENSITY_RANGE = 0.1;

// --- Post-Match Phase – Section Drain Rates ----------------------------------

/**
 * Lower bound of the per-minute leave rate as a fraction of section
 * capacity during post_match (3 %).
 * @const {number}
 */
const POST_MATCH_LEAVE_RATE_MIN = 0.03;

/**
 * Random range added to {@link POST_MATCH_LEAVE_RATE_MIN} (up to +5 %,
 * giving a ceiling of 8 %).
 * @const {number}
 */
const POST_MATCH_LEAVE_RATE_RANGE = 0.05;

/**
 * Lower bound of the post-match target occupancy fraction when
 * fast-forwarding section fill (70 %).
 * @const {number}
 */
const POST_MATCH_OCCUPANCY_MIN = 0.7;

/**
 * Random range added to {@link POST_MATCH_OCCUPANCY_MIN} (up to +10 %).
 * @const {number}
 */
const POST_MATCH_OCCUPANCY_RANGE = 0.1;

// --- Internal Flow – Hotspot Distribution ------------------------------------

/**
 * Number of sections randomly designated as high-traffic "hotspot"
 * bottleneck areas (e.g. main concourses).
 * @const {number}
 */
const NUM_CRITICAL_SECTIONS = 6;

/**
 * Fraction of the incoming crowd routed to hotspot sections during
 * pre_match (45 %).
 * @const {number}
 */
const HOTSPOT_CROWD_FRACTION = 0.45;

// --- Suite Fill / Empty Rates ------------------------------------------------

/**
 * Per-minute fill rate for suites as a fraction of suite capacity
 * during pre_match (5 %).
 * @const {number}
 */
const SUITE_FILL_RATE = 0.05;

/**
 * Per-minute empty rate for suites as a fraction of suite capacity
 * during post_match (10 %).
 * @const {number}
 */
const SUITE_EMPTY_RATE = 0.1;

// --- Gate Capacity Modifiers (Intelligence Actions) --------------------------

/**
 * Multiplier applied to a gate's capacity when the "openGate" crowd-
 * intelligence action is resolving or resolved (+40 %).
 * @const {number}
 */
const OPEN_GATE_CAPACITY_BOOST = 1.4;

/**
 * Fraction of occupied seats removed from a section per tick when the
 * "redirectCrowd" intelligence action is resolving (15 %).
 * @const {number}
 */
const REDIRECT_CROWD_DRAIN_FRACTION = 0.15;

/**
 * Multiplier applied to the number of people leaving when crowd
 * redirection is active (doubles the leaving-per-min stat).
 * @const {number}
 */
const REDIRECT_CROWD_LEAVING_MULTIPLIER = 2;

// --- Entry-Queue Drain (Post-Match) ------------------------------------------

/**
 * Number of people drained per simulation-minute from leftover entry
 * gate queues after the match has ended.
 * @const {number}
 */
const POST_MATCH_ENTRY_DRAIN_PER_MIN = 100;

// --- During-Match Background Gate Traffic ------------------------------------

/** @const {number} Minimum background entry-gate flow (people / min). */
const DURING_MATCH_ENTRY_FLOW_MIN = 10;

/** @const {number} Random range added to entry-gate background flow. */
const DURING_MATCH_ENTRY_FLOW_RANGE = 20;

/** @const {number} Minimum stragglers kept in entry queue. */
const DURING_MATCH_ENTRY_QUEUE_FLOOR = 2;

/** @const {number} Decay factor applied to the entry queue each tick. */
const DURING_MATCH_ENTRY_QUEUE_DECAY = 0.8;

/** @const {number} Random extra people added to entry queue each tick. */
const DURING_MATCH_ENTRY_QUEUE_JITTER = 8;

/** @const {number} Minimum background exit-gate flow (people / min). */
const DURING_MATCH_EXIT_FLOW_MIN = 15;

/** @const {number} Random range added to exit-gate background flow. */
const DURING_MATCH_EXIT_FLOW_RANGE = 25;

/** @const {number} Minimum people kept in exit queue. */
const DURING_MATCH_EXIT_QUEUE_FLOOR = 5;

/** @const {number} Decay factor applied to the exit queue each tick. */
const DURING_MATCH_EXIT_QUEUE_DECAY = 0.85;

/** @const {number} Random extra people added to exit queue each tick. */
const DURING_MATCH_EXIT_QUEUE_JITTER = 12;

// --- During-Match Phase-Start Gate Seeding -----------------------------------

/** @const {number} Base queue length seeded at entry gates on phase start. */
const PHASE_START_ENTRY_QUEUE_BASE = 5;

/** @const {number} Random range for entry queue seeding. */
const PHASE_START_ENTRY_QUEUE_RANGE = 10;

/** @const {number} Base flow rate seeded at entry gates on phase start. */
const PHASE_START_ENTRY_FLOW_BASE = 10;

/** @const {number} Random range for entry flow seeding. */
const PHASE_START_ENTRY_FLOW_RANGE = 20;

/** @const {number} Base queue length seeded at exit gates on phase start. */
const PHASE_START_EXIT_QUEUE_BASE = 8;

/** @const {number} Random range for exit queue seeding. */
const PHASE_START_EXIT_QUEUE_RANGE = 15;

/** @const {number} Base flow rate seeded at exit gates on phase start. */
const PHASE_START_EXIT_FLOW_BASE = 15;

/** @const {number} Random range for exit flow seeding. */
const PHASE_START_EXIT_FLOW_RANGE = 25;

// --- Post-Match Phase-Start Exit Gate Seeding --------------------------------

/** @const {number} Base exit-gate queue for post-match phase start. */
const POST_MATCH_EXIT_QUEUE_BASE = 50;

/** @const {number} Random range for post-match exit queue seeding. */
const POST_MATCH_EXIT_QUEUE_RANGE = 100;

/** @const {number} Base exit-gate flow for post-match phase start. */
const POST_MATCH_EXIT_FLOW_BASE = 50;

/** @const {number} Random range for post-match exit flow seeding. */
const POST_MATCH_EXIT_FLOW_RANGE = 30;

// --- Exit-Gate Weight Randomisation ------------------------------------------

/** @const {number} Minimum random weight assigned to an exit gate. */
const EXIT_GATE_WEIGHT_MIN = 0.2;

/** @const {number} Random range added to exit gate weight. */
const EXIT_GATE_WEIGHT_RANGE = 1.8;

// ──────────────────────────────────────────────
//  Type Definitions
// ──────────────────────────────────────────────

/**
 * @typedef {Object} GateState
 * @property {string}  id             - Unique gate identifier.
 * @property {string}  name           - Human-readable gate name.
 * @property {number}  capacity       - Maximum people processed per minute.
 * @property {number}  occupancy      - Current flow rate (people / minute).
 * @property {number}  queueLength    - People waiting outside the gate.
 * @property {number}  waitTime       - Estimated wait time in minutes.
 * @property {number}  density        - Queue density (0–1, fraction of max threshold).
 * @property {string}  status         - 'normal' | 'congested' | 'critical'.
 * @property {number}  totalProcessed - Running total of people processed.
 * @property {number}  [capacityModifier] - Temporary capacity multiplier set by intelligence actions.
 */

/**
 * @typedef {Object} SectionState
 * @property {string}  id                 - Unique section identifier.
 * @property {string}  name               - Human-readable section name.
 * @property {number}  capacity           - Maximum seating capacity.
 * @property {number}  occupiedSeats      - Current number of occupied seats.
 * @property {number}  crowdDensity       - Heatmap value (0–100) consumed by the UI.
 * @property {number}  occupancyRate      - Fraction of capacity occupied (0–1).
 * @property {number}  peopleEnteringPerMin - Inflow rate (people / minute).
 * @property {number}  peopleLeavingPerMin  - Outflow rate (people / minute).
 * @property {number}  movementSpeed      - Crowd movement speed (m/s).
 * @property {string}  flowDirection      - 'Entering' | 'Exiting' | 'Static'.
 * @property {number}  [activeIncidentTicks] - Remaining ticks for an active incident.
 * @property {number}  [flowModifier]     - Temporary flow multiplier set by intelligence actions.
 */

/**
 * @typedef {Object} SuiteState
 * @property {string} id            - Unique suite identifier.
 * @property {string} name          - Human-readable suite name.
 * @property {number} capacity      - Maximum suite capacity.
 * @property {number} occupiedSeats - Current number of occupied seats.
 * @property {number} occupancyRate - Fraction of capacity occupied (0–1).
 */

// ──────────────────────────────────────────────
//  StadiumSimulation Class
// ──────────────────────────────────────────────

/**
 * Core simulation engine for modelling crowd flow in and out of a stadium.
 *
 * The engine supports three sequential phases:
 * - **pre_match** – fans arrive through entry gates and fill seating sections.
 * - **during_match** – minor shuffling with occasional congestion incidents.
 * - **post_match** – fans drain from sections through exit gates.
 *
 * Each call to {@link StadiumSimulation#tick} advances the simulation by a
 * configurable number of simulated minutes and dispatches UI update events.
 */
class StadiumSimulation {
  /**
   * Create a new StadiumSimulation instance.
   * @param {number} [seed=12345] - Random seed (reserved for future PRNG use).
   */
  constructor(seed = 12345) {
    /** @type {number} Random seed for reproducibility (reserved). */
    this.seed = seed;

    /** @type {Map<string, GateState>} Entry gate map keyed by gate ID. */
    this.entryGates = new Map();

    /** @type {Map<string, GateState>} Exit gate map keyed by gate ID. */
    this.exitGates = new Map();

    /** @type {Map<string, SectionState>} Section map keyed by section ID. */
    this.sections = new Map();

    /** @type {Map<string, SuiteState>} Luxury suite map keyed by suite ID. */
    this.suites = new Map();

    /** @type {string} Current match phase: 'pre_match' | 'during_match' | 'post_match'. */
    this.phase = 'pre_match';

    /** @type {boolean} Whether the tick loop is active. */
    this.isRunning = false;

    /** @type {number|null} Handle returned by setInterval for the tick loop. */
    this.intervalId = null;

    /** @type {number} Monotonically increasing tick counter. */
    this.tickCount = 0;

    /** @type {number} Real-world milliseconds between ticks. */
    this.tickRate = TICK_RATE_MS;

    /** @type {number} Simulated-minutes multiplier per tick. */
    this.simSpeedMultiplier = SIM_SPEED_MULTIPLIER;

    // Overall stats
    /** @type {number} Cumulative count of people who have entered the stadium. */
    this.totalEntered = 0;

    /** @type {number} Cumulative count of people who have exited the stadium. */
    this.totalExited = 0;

    // Attach intelligence engine if available globally
    if (typeof window !== 'undefined' && window.CrowdIntelligenceEngine) {
      /** @type {Object|undefined} Optional crowd-intelligence engine instance. */
      this.intelligenceEngine = new window.CrowdIntelligenceEngine();
    }
  }

  // ────────────────────────────────────────────
  //  Entity Management API
  // ────────────────────────────────────────────

  /**
   * Register a new entry gate in the simulation.
   *
   * @param {string} id       - Unique identifier for the gate (e.g. 'node-1').
   * @param {string} name     - Display name (e.g. 'North Gate').
   * @param {number} capacity - Maximum throughput in people per minute.
   * @returns {void}
   */
  addEntryGate(id, name, capacity) {
    this.entryGates.set(id, {
      id,
      name,
      capacity, // Maximum people processed per minute
      occupancy: 0, // Rate of people currently flowing through
      queueLength: 0, // Number of people waiting outside
      waitTime: 0, // Estimated wait time in minutes
      density: 0, // 0-1 percentage of max queue threshold
      status: 'normal', // 'normal', 'congested', 'critical'
      // Internal tracking
      totalProcessed: 0,
    });
  }

  /**
   * Register a new exit gate in the simulation.
   *
   * @param {string} id       - Unique identifier for the gate.
   * @param {string} name     - Display name (e.g. 'South Exit').
   * @param {number} capacity - Maximum throughput in people per minute.
   * @returns {void}
   */
  addExitGate(id, name, capacity) {
    this.exitGates.set(id, {
      id,
      name,
      capacity,
      occupancy: 0,
      queueLength: 0,
      waitTime: 0,
      density: 0,
      status: 'normal',
      totalProcessed: 0,
    });
  }

  /**
   * Register a new seating section in the simulation.
   *
   * @param {string} id       - Unique identifier (e.g. 'node-112').
   * @param {string} name     - Display name (e.g. 'Section A').
   * @param {number} capacity - Maximum seat count.
   * @returns {void}
   */
  addSection(id, name, capacity) {
    this.sections.set(id, {
      id,
      name,
      capacity,
      occupiedSeats: 0,
      crowdDensity: 0, // Used by index.html (0-100)
      occupancyRate: 0, // 0-1 value
      peopleEnteringPerMin: 0,
      peopleLeavingPerMin: 0,
      movementSpeed: 1.4, // m/s
      flowDirection: 'Static',
    });
  }

  /**
   * Register a new luxury suite in the simulation.
   *
   * @param {string} id       - Unique identifier (e.g. 'suite-1').
   * @param {string} name     - Display name (e.g. 'VIP Suite A').
   * @param {number} capacity - Maximum occupant count.
   * @returns {void}
   */
  addSuite(id, name, capacity) {
    this.suites.set(id, {
      id,
      name,
      capacity,
      occupiedSeats: 0,
      occupancyRate: 0, // 0-1 value
    });
  }

  // ────────────────────────────────────────────
  //  Simulation Control API
  // ────────────────────────────────────────────

  /**
   * Transition the simulation to a new match phase.
   *
   * Depending on the target phase this method also performs instant
   * state adjustments (e.g. fast-forwarding section occupancy, seeding
   * gate queues) so that the UI reflects a plausible starting point
   * before the first tick fires.
   *
   * @param {string} phase - One of 'pre_match', 'during_match', 'halftime', 'post_match'.
   * @returns {void}
   */
  setPhase(phase) {
    console.log(`[Simulation] Phase changed to: ${phase}`);
    this.phase = phase;

    // Trigger event-based anomalies
    if (phase === 'halftime') {
      // Optional: implement halftime logic if needed
    } else if (phase === 'during_match') {
      // Instantly fast-forward section occupancy to 90-95 % when entering
      // the during_match phase so the stadium appears realistically full.
      let initialIncidentCount = 0;
      this.sections.forEach((sec) => {
        const targetOccupancy = sec.capacity * (TARGET_OCCUPANCY_MIN + Math.random() * TARGET_OCCUPANCY_RANGE);
        if (sec.occupiedSeats < targetOccupancy) {
          sec.occupiedSeats = targetOccupancy;
          this._updateSectionMetrics(sec);
        }
        // Seed a few immediate incidents so the phase visibly 'works' right away
        if (initialIncidentCount < INITIAL_INCIDENT_CAP && Math.random() < INITIAL_INCIDENT_PROBABILITY) {
          sec.activeIncidentTicks = INITIAL_INCIDENT_TICKS_BASE + Math.floor(Math.random() * INITIAL_INCIDENT_TICKS_RANGE);
          initialIncidentCount++;
        }
      });
      // Clear queues but pre-seed with realistic background flows so the UI doesn't look dead before the first tick
      this.entryGates.forEach((gate) => {
        gate.queueLength = PHASE_START_ENTRY_QUEUE_BASE + Math.floor(Math.random() * PHASE_START_ENTRY_QUEUE_RANGE);
        gate.occupancy = PHASE_START_ENTRY_FLOW_BASE + Math.random() * PHASE_START_ENTRY_FLOW_RANGE;
        gate.density = 0;
        gate.status = 'normal';
      });
      this.exitGates.forEach((gate) => {
        gate.queueLength = PHASE_START_EXIT_QUEUE_BASE + Math.floor(Math.random() * PHASE_START_EXIT_QUEUE_RANGE);
        gate.occupancy = PHASE_START_EXIT_FLOW_BASE + Math.random() * PHASE_START_EXIT_FLOW_RANGE;
        gate.density = 0;
        gate.status = 'normal';
      });
    } else if (phase === 'post_match') {
      // Instantly fast-forward section occupancy to 70-80 % so people have to leave
      this.sections.forEach((sec) => {
        const targetOccupancy = sec.capacity * (POST_MATCH_OCCUPANCY_MIN + Math.random() * POST_MATCH_OCCUPANCY_RANGE);
        if (sec.occupiedSeats < targetOccupancy) {
          sec.occupiedSeats = targetOccupancy;
          this._updateSectionMetrics(sec);
        }
      });
      // Clear entry gates, set some exit gate queues
      this.entryGates.forEach((gate) => {
        gate.queueLength = 0;
        gate.occupancy = 0;
      });
      this.exitGates.forEach((gate) => {
        gate.queueLength = POST_MATCH_EXIT_QUEUE_BASE + Math.floor(Math.random() * POST_MATCH_EXIT_QUEUE_RANGE);
        gate.occupancy = POST_MATCH_EXIT_FLOW_BASE + Math.random() * POST_MATCH_EXIT_FLOW_RANGE;
        gate.status = 'congested';
      });
    }
  }

  /**
   * Start the simulation tick loop.
   *
   * If the engine is already running this is a no-op.
   * @returns {void}
   */
  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    console.log('[Simulation] Engine started');
    this.intervalId = setInterval(() => this.tick(), this.tickRate);
  }

  /**
   * Stop the simulation tick loop.
   *
   * If the engine is already stopped this is a no-op.
   * @returns {void}
   */
  stop() {
    if (!this.isRunning) return;
    this.isRunning = false;
    console.log('[Simulation] Engine stopped');
    clearInterval(this.intervalId);
    this.intervalId = null;
  }

  // ────────────────────────────────────────────
  //  Core Physics Engine
  // ────────────────────────────────────────────

  /**
   * Advance the simulation by one tick.
   *
   * A single tick performs four sequential steps:
   * 1. Process external flow (gate arrivals / departures).
   * 2. Process internal flow (gate → section distribution).
   * 3. Feed data to the optional CrowdIntelligenceEngine and emit its results.
   * 4. Dispatch a `sim-tick` CustomEvent on `window` so the UI can re-render.
   *
   * @returns {void}
   */
  tick() {
    this.tickCount++;

    // Convert real-world tick interval to simulation minutes:
    //   (tickRate ms → seconds → minutes) × speed multiplier
    const minElapsed = (this.tickRate / 1000 / 60) * this.simSpeedMultiplier;

    // 1. Spawning / External Flow Model
    this.processExternalFlow(minElapsed);

    // 2. Internal Flow Distribution (Gates -> Sections)
    this.processInternalFlow(minElapsed);

    // 3. Update Intelligence Engine
    if (this.intelligenceEngine) {
      const intelOutput = this.intelligenceEngine.process(this);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('crowdIntelligenceUpdated', { detail: intelOutput }));
      }
    }

    // 4. Update UI event
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sim-tick', { detail: this }));
    }
  }

  /**
   * Process people arriving at / departing from gates each tick.
   *
   * Behaviour is phase-dependent:
   * - **pre_match**: New arrivals spawn outside entry gates, are processed
   *   through the gate at its capacity, and the queue / density / status
   *   metrics are updated.
   * - **post_match**: Exit gate queues are drained; leftover entry queues
   *   decay gradually.
   * - **during_match**: Small background traffic trickles through both
   *   gate types to keep the UI lively.
   *
   * @param {number} minElapsed - Simulation minutes elapsed this tick.
   * @returns {void}
   */
  processExternalFlow(minElapsed) {
    if (this.phase === 'pre_match') {
      // Spawn new arrivals outside entry gates
      this.entryGates.forEach((gate) => {
        // Bursty arrival rate: random fraction of capacity in [80 %, 140 %]
        const arrivalRatePerMin = gate.capacity * (ARRIVAL_RATE_MIN + Math.random() * ARRIVAL_RATE_RANGE);
        const arrivals = Math.floor(arrivalRatePerMin * minElapsed);

        gate.queueLength += arrivals;

        // Process queue – move as many queued people through as capacity allows
        let maxCanProcess = Math.floor(gate.capacity * minElapsed);
        // Lifecycle modifiers can temporarily modify gate capacity (e.g. if 'openGate' action was triggered)
        if (gate.capacityModifier)
          maxCanProcess = Math.floor(maxCanProcess * gate.capacityModifier);

        const processed = Math.min(gate.queueLength, maxCanProcess);

        gate.queueLength -= processed;
        gate.occupancy = processed / minElapsed; // flow rate
        gate.totalProcessed += processed;
        this.totalEntered += processed;

        // waitTime = remaining queue ÷ throughput capacity
        gate.waitTime = gate.queueLength / gate.capacity;
        // density normalised so queue == 2× capacity → 1.0
        gate.density = Math.min(1.0, gate.queueLength / (gate.capacity * GATE_DENSITY_CAPACITY_FACTOR));
        gate.status = gate.queueLength > gate.capacity * GATE_CONGESTION_THRESHOLD ? 'congested' : 'normal';
      });
    } else if (this.phase === 'post_match') {
      // Process exits
      this.exitGates.forEach((gate) => {
        let maxCanProcess = Math.floor(gate.capacity * minElapsed);
        if (gate.capacityModifier)
          maxCanProcess = Math.floor(maxCanProcess * gate.capacityModifier);

        const processed = Math.min(gate.queueLength, maxCanProcess);

        gate.queueLength -= processed;
        gate.occupancy = processed / minElapsed;
        gate.totalProcessed += processed;
        this.totalExited += processed;

        gate.waitTime = gate.queueLength / gate.capacity;
        gate.density = Math.min(1.0, gate.queueLength / (gate.capacity * GATE_DENSITY_CAPACITY_FACTOR));
        gate.status = gate.queueLength > gate.capacity * GATE_CONGESTION_THRESHOLD ? 'congested' : 'normal';
      });

      // Clear entry gates queues slowly if any left
      this.entryGates.forEach((gate) => {
        gate.queueLength = Math.max(0, gate.queueLength - Math.floor(POST_MATCH_ENTRY_DRAIN_PER_MIN * minElapsed));
        gate.occupancy = 0; // Ensure flow stops completely
        gate.density = 0;
        gate.status = 'normal';
      });
    } else {
      // during_match: gate influx should not arise as people are already seated, but there is some steady traffic
      this.entryGates.forEach((gate) => {
        gate.occupancy = DURING_MATCH_ENTRY_FLOW_MIN + Math.random() * DURING_MATCH_ENTRY_FLOW_RANGE;
        // Force a small persistent queue to simulate stragglers at security
        gate.queueLength = Math.max(
          DURING_MATCH_ENTRY_QUEUE_FLOOR,
          Math.floor(gate.queueLength * DURING_MATCH_ENTRY_QUEUE_DECAY) + Math.floor(Math.random() * DURING_MATCH_ENTRY_QUEUE_JITTER)
        );
        gate.density = 0;
        gate.status = 'normal';
      });

      // Handle early exiters trickling out
      this.exitGates.forEach((gate) => {
        gate.occupancy = DURING_MATCH_EXIT_FLOW_MIN + Math.random() * DURING_MATCH_EXIT_FLOW_RANGE;
        // Force a small persistent queue for exiters waiting for rides/friends
        gate.queueLength = Math.max(
          DURING_MATCH_EXIT_QUEUE_FLOOR,
          Math.floor(gate.queueLength * DURING_MATCH_EXIT_QUEUE_DECAY) + Math.floor(Math.random() * DURING_MATCH_EXIT_QUEUE_JITTER)
        );
        gate.totalProcessed += gate.occupancy * minElapsed;
        gate.waitTime = 0;
        gate.density = 0;
        gate.status = 'normal';
      });
    }
  }

  /**
   * Distribute people from gates into sections (and vice versa).
   *
   * Behaviour is phase-dependent:
   * - **pre_match**: Newly entered people are split between a set of
   *   randomly chosen "hotspot" sections and the remaining sections,
   *   weighted by {@link HOTSPOT_CROWD_FRACTION}.
   * - **during_match**: Each section is independently simulated with a
   *   small chance of spawning a localised crowd incident.
   * - **post_match**: Sections drain at a controlled rate and the
   *   departing people are routed to exit gate queues using randomised
   *   gate-preference weights.
   *
   * Suites are processed after sections in every phase with simplified
   * fill / empty logic.
   *
   * @param {number} minElapsed - Simulation minutes elapsed this tick.
   * @returns {void}
   */
  processInternalFlow(minElapsed) {
    if (this.phase === 'pre_match') {
      // People move from entry gates into sections
      // Calculate total new people entering the stadium this tick
      let newlyEntered = 0;
      this.entryGates.forEach((g) => {
        newlyEntered += g.occupancy * minElapsed;
      });

      // Distribute them among unfilled sections, favoring a few "critical" bottleneck areas
      const unfilledSections = Array.from(this.sections.values()).filter(
        (s) => s.occupiedSeats < s.capacity
      );
      if (unfilledSections.length > 0 && newlyEntered > 0) {
        // Pick permanent hotspots if not picked yet – these remain for the
        // entire simulation run so the same concourses consistently congest.
        if (!this.criticalSectionIds) {
          this.criticalSectionIds = new Set(
            unfilledSections
              .map((s) => s.id)
              .sort(() => 0.5 - Math.random())
              .slice(0, NUM_CRITICAL_SECTIONS)
          );
        }

        const hotspots = unfilledSections.filter((s) => this.criticalSectionIds.has(s.id));
        const normals = unfilledSections.filter((s) => !this.criticalSectionIds.has(s.id));

        // Route HOTSPOT_CROWD_FRACTION of the crowd to the hotspot sections;
        // the remainder is distributed evenly among the other sections.
        const hotspotPeople = hotspots.length > 0 ? newlyEntered * HOTSPOT_CROWD_FRACTION : 0;
        const normalPeople = newlyEntered - hotspotPeople;

        /**
         * Evenly distribute a pool of people across a list of target sections,
         * capping each section at its remaining capacity.
         *
         * @param {SectionState[]} targets     - Sections to receive people.
         * @param {number}         peopleCount - Total people to distribute.
         * @returns {void}
         */
        const distributeTo = (targets, peopleCount) => {
          if (targets.length === 0 || peopleCount <= 0) return;
          let perTarget = Math.floor(peopleCount / targets.length);
          if (perTarget === 0) perTarget = 1;

          targets.forEach((sec) => {
            if (peopleCount <= 0) return;
            const space = sec.capacity - sec.occupiedSeats;
            const entering = Math.min(space, perTarget, peopleCount);

            sec.peopleEnteringPerMin = entering / minElapsed;
            sec.peopleLeavingPerMin = 0;
            sec.occupiedSeats += entering;
            peopleCount -= entering;

            sec.flowDirection = 'Entering';
            sec.movementSpeed = 1.2 + Math.random() * 0.4;
            this._updateSectionMetrics(sec);
          });
        };

        // Shuffle slightly to vary which section gets the remainder
        hotspots.sort(() => 0.5 - Math.random());
        normals.sort(() => 0.5 - Math.random());

        distributeTo(hotspots, hotspotPeople);
        distributeTo(normals, normalPeople);
      }
    } else if (this.phase === 'during_match') {
      // Minor shuffling, but with occasional congestion spikes and rare critical anomalies
      this.sections.forEach((sec) => {
        // Decrement active incident countdown, or probabilistically start a new one
        if (sec.activeIncidentTicks > 0) {
          sec.activeIncidentTicks--;
        } else if (Math.random() < INCIDENT_PROBABILITY) {
          // Start a new incident lasting INCIDENT_DURATION_MIN .. INCIDENT_DURATION_MIN + INCIDENT_DURATION_RANGE − 1 ticks
          sec.activeIncidentTicks = INCIDENT_DURATION_MIN + Math.floor(Math.random() * INCIDENT_DURATION_RANGE);
        }

        const isCriticalEvent = sec.activeIncidentTicks > 0;
        const isBusy = !isCriticalEvent && Math.random() < BUSY_SPIKE_PROBABILITY;

        if (isCriticalEvent) {
          // Massive localized traffic spike simulating an incident or major bathroom/concession rush
          sec.peopleEnteringPerMin = 80 + Math.random() * 60; // 80-140 per min entering
          sec.peopleLeavingPerMin = 5 + Math.random() * 10; // barely anyone leaving the area
          sec.movementSpeed = 0.05 + Math.random() * 0.1; // Standstill traffic
          sec.flowDirection = 'Entering';
        } else if (isBusy) {
          sec.peopleEnteringPerMin = 20 + Math.random() * 30; // 20-50 per min
          sec.peopleLeavingPerMin = 20 + Math.random() * 30;
          sec.movementSpeed = 0.2 + Math.random() * 0.3; // Slow speed due to crowding
          sec.flowDirection = Math.random() > 0.5 ? 'Entering' : 'Exiting';
        } else {
          sec.peopleEnteringPerMin = Math.random() * 5;
          sec.peopleLeavingPerMin = Math.random() * 5;
          sec.movementSpeed = 0.8 + Math.random() * 0.4;
          sec.flowDirection = 'Static';
        }

        // Allow occupancy to organically drift based on net flow (entering − leaving)
        sec.occupiedSeats += (sec.peopleEnteringPerMin - sec.peopleLeavingPerMin) * minElapsed;
        sec.occupiedSeats = Math.max(0, Math.min(sec.capacity, sec.occupiedSeats));

        this._updateSectionMetrics(sec);
      });
    } else if (this.phase === 'post_match') {
      // People leave sections and go to exit gates
      let totalLeavingThisTick = 0;

      this.sections.forEach((sec) => {
        // Drain sections more realistically so they don't dump 80,000 people into the gates in 3 minutes.
        // Leave rate is a random fraction of capacity ∈ [3 %, 8 %] per simulated minute.
        const leaveRatePerMin = sec.capacity * (POST_MATCH_LEAVE_RATE_MIN + Math.random() * POST_MATCH_LEAVE_RATE_RANGE);
        const leaving = Math.min(sec.occupiedSeats, Math.floor(leaveRatePerMin * minElapsed));

        sec.peopleEnteringPerMin = 0;
        sec.peopleLeavingPerMin = leaving / minElapsed;
        sec.occupiedSeats -= leaving;

        totalLeavingThisTick += leaving;

        if (sec.occupiedSeats === 0 && leaving === 0) {
          sec.flowDirection = 'Static';
          sec.movementSpeed = 0; // Completely empty, no traffic
        } else {
          sec.flowDirection = 'Exiting';
          sec.movementSpeed = 0.8 + Math.random() * 0.4; // Slower exit due to crowding
        }

        this._updateSectionMetrics(sec);
      });

      // Route exiting people to exit gates' queues using randomised preference weights
      const exits = Array.from(this.exitGates.values());
      if (exits.length > 0 && totalLeavingThisTick > 0) {
        // Assign randomised weights once and normalise so they sum to 1.
        // This simulates uneven gate popularity (proximity, signage, habit).
        if (!this.exitGateWeights) {
          this.exitGateWeights = exits.map(() => EXIT_GATE_WEIGHT_MIN + Math.random() * EXIT_GATE_WEIGHT_RANGE);
          const totalWeight = this.exitGateWeights.reduce((a, b) => a + b, 0);
          this.exitGateWeights = this.exitGateWeights.map((w) => w / totalWeight);
        }
        exits.forEach((gate, idx) => {
          const perGate = Math.floor(totalLeavingThisTick * this.exitGateWeights[idx]);
          gate.queueLength += perGate;
        });
      }
    }

    // Process suites similarly (simplified)
    this.suites.forEach((suite) => {
      if (this.phase === 'pre_match') {
        const fillRate = suite.capacity * SUITE_FILL_RATE * minElapsed;
        suite.occupiedSeats = Math.min(suite.capacity, suite.occupiedSeats + fillRate);
      } else if (this.phase === 'post_match') {
        const emptyRate = suite.capacity * SUITE_EMPTY_RATE * minElapsed;
        suite.occupiedSeats = Math.max(0, suite.occupiedSeats - emptyRate);
      }
      suite.occupancyRate = suite.capacity > 0 ? suite.occupiedSeats / suite.capacity : 0;
    });
  }

  /**
   * Recalculate derived metrics for a single section after its raw
   * counters have been updated.
   *
   * During the match phase the heatmap density reflects concourse
   * congestion rather than seat occupancy: incident sections show
   * high density while calm sections stay near zero.
   *
   * @param {SectionState} sec - The section to update.
   * @returns {void}
   * @private
   */
  _updateSectionMetrics(sec) {
    sec.occupancyRate = sec.capacity > 0 ? sec.occupiedSeats / sec.capacity : 0;

    if (this.phase === 'during_match') {
      // Heatmap represents concourse. If incident, concourse is flooded. Otherwise, empty (fans seated).
      if (sec.activeIncidentTicks > 0) {
        sec.crowdDensity = (INCIDENT_DENSITY_MIN + Math.random() * INCIDENT_DENSITY_RANGE) * 100;
      } else {
        sec.crowdDensity = (CALM_DENSITY_MIN + Math.random() * CALM_DENSITY_RANGE) * 100;
      }
    } else {
      sec.crowdDensity = sec.occupancyRate * 100;
    }
  }

  /**
   * Apply runtime modifiers from the CrowdIntelligenceEngine's active actions.
   *
   * This hook is called by the intelligence layer and can temporarily
   * boost gate throughput ("openGate") or forcibly reroute people away
   * from a congested section ("redirectCrowd").
   *
   * All modifiers are reset at the start of every call so that expired
   * actions naturally stop having an effect.
   *
   * @param {Map<string, Object>|null} activeActions - Map of locationKey → action
   *   objects. Each action has `actionId` ('openGate' | 'redirectCrowd') and
   *   `phase` ('pending' | 'resolving' | 'resolved'). May be `null` if there
   *   are no active actions.
   * @returns {void}
   */
  applyLifecycleModifiers(activeActions) {
    // Reset modifiers
    this.entryGates.forEach((g) => (g.capacityModifier = 1.0));
    this.exitGates.forEach((g) => (g.capacityModifier = 1.0));
    this.sections.forEach((s) => (s.flowModifier = 1.0));

    if (!activeActions) return;

    activeActions.forEach((action, locationKey) => {
      // locationKey looks like "Section node-112" or "Entry Gate node-1"
      if (action.actionId === 'openGate' && locationKey.includes('Gate')) {
        const idMatch = locationKey.match(/Gate (.+)/);
        if (idMatch) {
          const gateId = idMatch[1];
          // Boost capacity when resolving/resolved
          if (action.phase === 'resolving' || action.phase === 'resolved') {
            if (this.entryGates.has(gateId)) this.entryGates.get(gateId).capacityModifier = OPEN_GATE_CAPACITY_BOOST;
            if (this.exitGates.has(gateId)) this.exitGates.get(gateId).capacityModifier = OPEN_GATE_CAPACITY_BOOST;
          }
        }
      } else if (action.actionId === 'redirectCrowd' && locationKey.includes('Section')) {
        const idMatch = locationKey.match(/Section (.+)/);
        if (idMatch) {
          const secId = idMatch[1];
          if (action.phase === 'resolving') {
            if (this.sections.has(secId)) {
              const sec = this.sections.get(secId);
              // Dramatically increase people leaving and reduce occupancy to simulate rerouting
              const leaving = Math.floor(sec.occupiedSeats * REDIRECT_CROWD_DRAIN_FRACTION);
              sec.occupiedSeats -= leaving;
              sec.peopleLeavingPerMin += leaving * REDIRECT_CROWD_LEAVING_MULTIPLIER;
              this._updateSectionMetrics(sec);
            }
          }
        }
      }
    });
  }
}

// ──────────────────────────────────────────────
//  Module Exports
// ──────────────────────────────────────────────
//
// Three export strategies are provided so the class works in every
// environment the project targets:
//
//   1. Browser global  – `window.StadiumSimulation` for classic <script> tags.
//   2. CommonJS        – `module.exports` for Node.js / bundlers that use require().
//   3. ES Module       – named `export` for modern `import { StadiumSimulation }` usage.
//
// Only the first matching path executes at runtime; the ESM export is
// a static declaration and is always present in ESM-capable environments.

if (typeof window !== 'undefined') {
  window.StadiumSimulation = StadiumSimulation;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { StadiumSimulation };
}

export { StadiumSimulation };
