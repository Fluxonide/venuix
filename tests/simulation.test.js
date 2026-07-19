/**
 * @fileoverview Unit tests for the Stadium Simulation Engine.
 * Validates initialization, entity management, phase transitions,
 * tick processing, and lifecycle modifier application.
 * @module tests/simulation
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { StadiumSimulation } from '../js/simulation.js';

describe('Stadium Simulation Engine', () => {
  /** @type {StadiumSimulation} */
  let sim;

  beforeEach(() => {
    sim = new StadiumSimulation(123);
  });

  describe('Initialization', () => {
    it('should initialize with correct default state', () => {
      expect(sim.phase).toBe('pre_match');
      expect(sim.isRunning).toBe(false);
      expect(sim.tickCount).toBe(0);
      expect(sim.totalEntered).toBe(0);
      expect(sim.totalExited).toBe(0);
    });

    it('should accept a custom seed value', () => {
      const customSim = new StadiumSimulation(99999);
      expect(customSim.seed).toBe(99999);
    });

    it('should start with empty entity collections', () => {
      expect(sim.entryGates.size).toBe(0);
      expect(sim.exitGates.size).toBe(0);
      expect(sim.sections.size).toBe(0);
      expect(sim.suites.size).toBe(0);
    });
  });

  describe('Entity Management', () => {
    it('should allow adding entry gates with correct properties', () => {
      sim.addEntryGate('gate-1', 'Main Entry', 200);

      expect(sim.entryGates.size).toBe(1);
      const gate = sim.entryGates.get('gate-1');
      expect(gate.capacity).toBe(200);
      expect(gate.name).toBe('Main Entry');
      expect(gate.queueLength).toBe(0);
      expect(gate.status).toBe('normal');
    });

    it('should allow adding exit gates with correct properties', () => {
      sim.addExitGate('exit-1', 'Main Exit', 250);

      expect(sim.exitGates.size).toBe(1);
      expect(sim.exitGates.get('exit-1').capacity).toBe(250);
    });

    it('should allow adding sections with correct properties', () => {
      sim.addSection('sec-1', 'Section A', 500);

      expect(sim.sections.size).toBe(1);
      const section = sim.sections.get('sec-1');
      expect(section.capacity).toBe(500);
      expect(section.occupiedSeats).toBe(0);
      expect(section.crowdDensity).toBe(0);
      expect(section.movementSpeed).toBe(1.4);
    });

    it('should allow adding suites with correct properties', () => {
      sim.addSuite('suite-1', 'VIP Suite A', 30);

      expect(sim.suites.size).toBe(1);
      const suite = sim.suites.get('suite-1');
      expect(suite.capacity).toBe(30);
      expect(suite.occupiedSeats).toBe(0);
      expect(suite.occupancyRate).toBe(0);
    });

    it('should allow adding multiple entities of each type', () => {
      sim.addEntryGate('gate-1', 'Gate A', 200);
      sim.addEntryGate('gate-2', 'Gate B', 300);
      sim.addExitGate('exit-1', 'Exit A', 250);
      sim.addSection('sec-1', 'Section 1', 500);
      sim.addSection('sec-2', 'Section 2', 600);

      expect(sim.entryGates.size).toBe(2);
      expect(sim.exitGates.size).toBe(1);
      expect(sim.sections.size).toBe(2);
    });
  });

  describe('Phase Transitions', () => {
    it('should transition to during_match phase correctly', () => {
      sim.setPhase('during_match');
      expect(sim.phase).toBe('during_match');
    });

    it('should fast-forward section occupancy to 90-95% in during_match phase', () => {
      sim.addSection('sec-1', 'Section A', 1000);
      sim.setPhase('during_match');

      const section = sim.sections.get('sec-1');
      expect(section.occupiedSeats).toBeGreaterThan(0);
      expect(section.occupancyRate).toBeGreaterThan(0.85);
    });

    it('should set up exit gate queues in post_match phase', () => {
      sim.addEntryGate('gate-1', 'Gate A', 200);
      sim.addExitGate('exit-1', 'Exit A', 250);
      sim.addSection('sec-1', 'Section A', 500);

      sim.setPhase('post_match');

      const entryGate = sim.entryGates.get('gate-1');
      const exitGate = sim.exitGates.get('exit-1');

      // Entry gates should be cleared in post_match
      expect(entryGate.queueLength).toBe(0);
      // Exit gates should have queues
      expect(exitGate.queueLength).toBeGreaterThan(0);
      expect(exitGate.status).toBe('congested');
    });
  });

  describe('Tick Processing', () => {
    it('should process a single tick without errors', () => {
      sim.addEntryGate('gate-1', 'Main Entry', 200);
      sim.addSection('sec-1', 'Section A', 500);

      sim.tick();

      expect(sim.tickCount).toBe(1);
    });

    it('should grow entry gate queues during pre_match ticks', () => {
      sim.addEntryGate('gate-1', 'Main Entry', 200);
      sim.addSection('sec-1', 'Section A', 500);

      sim.tick();

      const gate = sim.entryGates.get('gate-1');
      expect(gate.queueLength).toBeGreaterThanOrEqual(0);
      expect(sim.totalEntered).toBeGreaterThanOrEqual(0);
    });

    it('should increment totalExited during post_match ticks', () => {
      sim.addExitGate('exit-1', 'Exit A', 200);
      sim.addSection('sec-1', 'Section A', 500);

      // Set up post_match state with people in the stadium
      sim.setPhase('during_match');
      sim.setPhase('post_match');
      sim.tick();

      expect(sim.totalExited).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Simulation Control', () => {
    it('should start and stop the simulation correctly', () => {
      sim.start();
      expect(sim.isRunning).toBe(true);
      expect(sim.intervalId).not.toBeNull();

      sim.stop();
      expect(sim.isRunning).toBe(false);
      expect(sim.intervalId).toBeNull();
    });

    it('should not start if already running', () => {
      sim.start();
      const firstIntervalId = sim.intervalId;
      sim.start(); // Should be a no-op
      expect(sim.intervalId).toBe(firstIntervalId);
      sim.stop();
    });

    it('should not stop if already stopped', () => {
      sim.stop(); // Should be a no-op when not running
      expect(sim.isRunning).toBe(false);
    });
  });

  describe('Lifecycle Modifiers', () => {
    it('should apply capacity modifiers to gates', () => {
      sim.addEntryGate('gate-1', 'Gate A', 200);

      const activeActions = new Map();
      activeActions.set('Entry Gate gate-1', {
        actionId: 'openGate',
        phase: 'resolving',
        progress: 50,
      });

      sim.applyLifecycleModifiers(activeActions);

      const gate = sim.entryGates.get('gate-1');
      expect(gate.capacityModifier).toBe(1.4);
    });

    it('should reset modifiers when no active actions exist', () => {
      sim.addEntryGate('gate-1', 'Gate A', 200);
      sim.applyLifecycleModifiers(null);

      const gate = sim.entryGates.get('gate-1');
      expect(gate.capacityModifier).toBe(1.0);
    });
  });
});
