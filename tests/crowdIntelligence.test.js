/**
 * @fileoverview Unit tests for the Crowd Intelligence Engine.
 * Validates initialization, simulation state processing, alert generation,
 * density classification, risk assessment, and action lifecycle tracking.
 * @module tests/crowdIntelligence
 */

import { describe, it, expect } from 'vitest';
import { CrowdIntelligenceEngine } from '../js/crowdIntelligence.js';

/**
 * Creates a mock simulation state for testing.
 * @param {Object} overrides - Properties to override in the mock state.
 * @returns {Object} A mock simulation state object.
 */
function createMockSimState(overrides = {}) {
  return {
    phase: 'pre_match',
    sections: [],
    entryGates: new Map(),
    exitGates: new Map(),
    ...overrides,
  };
}

/**
 * Creates a mock section for testing.
 * @param {Object} overrides - Properties to override in the mock section.
 * @returns {Object} A mock section object.
 */
function createMockSection(overrides = {}) {
  return {
    id: 'sec-1',
    name: 'Section 1',
    capacity: 100,
    occupiedSeats: 10,
    peopleEnteringPerMin: 2,
    peopleLeavingPerMin: 0,
    movementSpeed: 1.4,
    flowDirection: 'Static',
    ...overrides,
  };
}

describe('Crowd Intelligence Engine', () => {
  describe('Initialization', () => {
    it('should initialize with empty history and action state', () => {
      const engine = new CrowdIntelligenceEngine();
      expect(engine.history.stadium.length).toBe(0);
      expect(Object.keys(engine.history.sections).length).toBe(0);
      expect(engine.actionLog.length).toBe(0);
      expect(engine.activeActions.size).toBe(0);
    });

    it('should set maxHistoryLength to 12 (1 minute of 5s ticks)', () => {
      const engine = new CrowdIntelligenceEngine();
      expect(engine.maxHistoryLength).toBe(12);
    });
  });

  describe('Processing Simulation State', () => {
    it('should return output with all required properties', () => {
      const engine = new CrowdIntelligenceEngine();
      const mockState = createMockSimState({
        sections: new Map([['sec-1', createMockSection()]]),
        entryGates: new Map(),
        exitGates: new Map(),
      });

      const output = engine.process(mockState);

      expect(output).toHaveProperty('stadiumSummary');
      expect(output).toHaveProperty('sections');
      expect(output).toHaveProperty('alerts');
      expect(output).toHaveProperty('recommendedRoutes');
      expect(output).toHaveProperty('actionLog');
    });

    it('should classify low occupancy stadium as Low density', () => {
      const engine = new CrowdIntelligenceEngine();
      const mockState = createMockSimState({
        sections: new Map([
          ['sec-1', createMockSection({ occupiedSeats: 10 })],
          ['node-concourse', createMockSection({
            id: 'node-concourse',
            name: 'Concourse A',
            capacity: 500,
            occupiedSeats: 25,
            peopleEnteringPerMin: 10,
            peopleLeavingPerMin: 5,
            movementSpeed: 1.5,
            flowDirection: 'Entering',
          })],
        ]),
        entryGates: new Map([
          ['gate-1', { id: 'gate-1', capacity: 100, occupancy: 5, queueLength: 0, waitTime: 0 }],
        ]),
        exitGates: new Map(),
      });

      const output = engine.process(mockState);

      expect(output.stadiumSummary.overallDensity).toBe('Low');
      expect(output.stadiumSummary.occupancyPercentage).toBeLessThan(10);
    });

    it('should process all sections and include them in output', () => {
      const engine = new CrowdIntelligenceEngine();
      const mockState = createMockSimState({
        sections: new Map([
          ['sec-1', createMockSection()],
          ['sec-2', createMockSection({ id: 'sec-2', name: 'Section 2' })],
        ]),
        entryGates: new Map(),
        exitGates: new Map(),
      });

      const output = engine.process(mockState);

      expect(output.sections.length).toBe(2);
      expect(output.sections[0].id).toBe('sec-1');
      expect(output.sections[1].id).toBe('sec-2');
    });

    it('should include section congestion data in output', () => {
      const engine = new CrowdIntelligenceEngine();
      const mockState = createMockSimState({
        sections: new Map([['sec-1', createMockSection()]]),
        entryGates: new Map(),
        exitGates: new Map(),
      });

      const output = engine.process(mockState);
      const section = output.sections[0];

      expect(section).toHaveProperty('occupancyPercentage');
      expect(section).toHaveProperty('congestionPercentage');
      expect(section).toHaveProperty('crowdStatus');
      expect(section).toHaveProperty('riskLevel');
      expect(section).toHaveProperty('enteringPerMin');
      expect(section).toHaveProperty('leavingPerMin');
      expect(section).toHaveProperty('movementSpeed');
      expect(section).toHaveProperty('movementDirection');
    });
  });

  describe('Alert Generation', () => {
    it('should generate alerts when entry gates have long queues (>60)', () => {
      const engine = new CrowdIntelligenceEngine();
      const mockState = createMockSimState({
        sections: new Map(),
        entryGates: new Map([
          ['gate-1', {
            id: 'gate-1',
            capacity: 100,
            occupancy: 100,
            queueLength: 150,
            waitTime: 1.5,
          }],
        ]),
        exitGates: new Map(),
      });

      const output = engine.process(mockState);

      expect(output.alerts.length).toBeGreaterThan(0);
      expect(output.alerts[0].severity).toBe('Critical');
      expect(output.alerts[0].location).toContain('Gate gate-1');
      expect(output.alerts[0].actionId).toBe('openGate');
    });

    it('should not generate gate alerts for short queues (<=60)', () => {
      const engine = new CrowdIntelligenceEngine();
      const mockState = createMockSimState({
        sections: new Map(),
        entryGates: new Map([
          ['gate-1', {
            id: 'gate-1',
            capacity: 100,
            occupancy: 30,
            queueLength: 40,
            waitTime: 0.4,
          }],
        ]),
        exitGates: new Map(),
      });

      const output = engine.process(mockState);

      // Should have no gate alerts (sections might generate alerts depending on randomness)
      const gateAlerts = output.alerts.filter((a) => a.location && a.location.includes('Gate'));
      expect(gateAlerts.length).toBe(0);
    });

    it('should limit alerts to a maximum of 6', () => {
      const engine = new CrowdIntelligenceEngine();
      const gates = new Map();
      // Create many congested gates to potentially generate many alerts
      for (let i = 0; i < 10; i++) {
        gates.set(`gate-${i}`, {
          id: `gate-${i}`,
          capacity: 100,
          occupancy: 100,
          queueLength: 200,
          waitTime: 2.0,
        });
      }

      const mockState = createMockSimState({
        sections: new Map(),
        entryGates: gates,
        exitGates: new Map(),
      });

      const output = engine.process(mockState);

      expect(output.alerts.length).toBeLessThanOrEqual(6);
    });
  });

  describe('Action Lifecycle Tracking', () => {
    it('should register and track executed actions', () => {
      const engine = new CrowdIntelligenceEngine();
      engine.executeAction({}, 'openGate', 'Entry Gate gate-1');

      expect(engine.activeActions.has('Entry Gate gate-1')).toBe(true);
      const action = engine.activeActions.get('Entry Gate gate-1');
      expect(action.actionId).toBe('openGate');
      expect(action.phase).toBe('taking_action');
      expect(action.logged).toBe(false);
    });

    it('should include action log in output (last 5 entries)', () => {
      const engine = new CrowdIntelligenceEngine();
      const mockState = createMockSimState({
        sections: new Map(),
        entryGates: new Map(),
        exitGates: new Map(),
      });

      const output = engine.process(mockState);
      expect(output.actionLog).toBeDefined();
      expect(Array.isArray(output.actionLog)).toBe(true);
    });
  });

  describe('Density Classification', () => {
    it('should classify density levels correctly', () => {
      const engine = new CrowdIntelligenceEngine();

      // Access private method for unit testing
      expect(engine._classifyDensity(0)).toBe('Low');
      expect(engine._classifyDensity(20)).toBe('Low');
      expect(engine._classifyDensity(40)).toBe('Low');
      expect(engine._classifyDensity(50)).toBe('Moderate');
      expect(engine._classifyDensity(70)).toBe('Moderate');
      expect(engine._classifyDensity(80)).toBe('High');
      expect(engine._classifyDensity(90)).toBe('High');
      expect(engine._classifyDensity(95)).toBe('Critical');
      expect(engine._classifyDensity(100)).toBe('Critical');
    });
  });

  describe('Risk Classification', () => {
    it('should classify risk levels correctly', () => {
      const engine = new CrowdIntelligenceEngine();

      expect(engine._classifyRisk(0)).toBe('Low');
      expect(engine._classifyRisk(29)).toBe('Low');
      expect(engine._classifyRisk(30)).toBe('Medium');
      expect(engine._classifyRisk(60)).toBe('Medium');
      expect(engine._classifyRisk(70)).toBe('High');
      expect(engine._classifyRisk(80)).toBe('High');
      expect(engine._classifyRisk(81)).toBe('Critical');
      expect(engine._classifyRisk(100)).toBe('Critical');
    });
  });

  describe('Prediction', () => {
    it('should return zero for empty history', () => {
      const engine = new CrowdIntelligenceEngine();
      const result = engine._predict([], 60000);
      expect(result).toBe(0);
    });

    it('should return the value for single-entry history', () => {
      const engine = new CrowdIntelligenceEngine();
      const result = engine._predict([{ time: 1000, val: 42 }], 60000);
      expect(result).toBe(42);
    });

    it('should clamp predictions to 0-100 range', () => {
      const engine = new CrowdIntelligenceEngine();
      // Rapidly increasing trend that would predict > 100
      const history = [
        { time: 0, val: 80 },
        { time: 1000, val: 99 },
      ];
      const result = engine._predict(history, 60000);
      expect(result).toBeLessThanOrEqual(100);
      expect(result).toBeGreaterThanOrEqual(0);
    });
  });
});
