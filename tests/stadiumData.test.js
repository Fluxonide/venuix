/**
 * @fileoverview Unit tests for Stadium Data integrity.
 * Validates the structure, completeness, and consistency of all
 * static data exports (RAG knowledge base, sustainability metrics,
 * transit schedules, food stalls, and translations).
 * @module tests/stadiumData
 */

import { describe, it, expect } from 'vitest';
import {
  RAG_DATABASE,
  SUSTAINABILITY_METRICS,
  TRANSIT_SCHEDULE,
  FOOD_STALLS,
  TRANSLATIONS,
} from '../js/stadiumData.js';

describe('Stadium Data Integrity', () => {
  describe('RAG Knowledge Base', () => {
    it('should have a non-empty RAG database array', () => {
      expect(RAG_DATABASE).toBeDefined();
      expect(Array.isArray(RAG_DATABASE)).toBe(true);
      expect(RAG_DATABASE.length).toBeGreaterThan(0);
    });

    it('should have all required fields in each RAG entry', () => {
      RAG_DATABASE.forEach((entry) => {
        expect(entry).toHaveProperty('id');
        expect(entry).toHaveProperty('category');
        expect(entry).toHaveProperty('title');
        expect(entry).toHaveProperty('content');
        expect(entry).toHaveProperty('keywords');
        expect(typeof entry.id).toBe('string');
        expect(typeof entry.content).toBe('string');
        expect(Array.isArray(entry.keywords)).toBe(true);
      });
    });

    it('should have unique IDs for all RAG entries', () => {
      const ids = RAG_DATABASE.map((entry) => entry.id);
      const uniqueIds = new Set(ids);
      expect(uniqueIds.size).toBe(ids.length);
    });

    it('should have non-empty keywords for each RAG entry', () => {
      RAG_DATABASE.forEach((entry) => {
        expect(entry.keywords.length).toBeGreaterThan(0);
      });
    });

    it('should cover all expected categories', () => {
      const categories = new Set(RAG_DATABASE.map((e) => e.category));
      expect(categories.has('Layout')).toBe(true);
      expect(categories.has('Safety')).toBe(true);
      expect(categories.has('Transportation')).toBe(true);
    });
  });

  describe('Sustainability Metrics', () => {
    it('should have all four metric categories defined', () => {
      expect(SUSTAINABILITY_METRICS).toBeDefined();
      expect(SUSTAINABILITY_METRICS).toHaveProperty('smartBins');
      expect(SUSTAINABILITY_METRICS).toHaveProperty('solarGrid');
      expect(SUSTAINABILITY_METRICS).toHaveProperty('waterUsage');
      expect(SUSTAINABILITY_METRICS).toHaveProperty('carbonOffset');
    });

    it('should have correct baseline values', () => {
      expect(SUSTAINABILITY_METRICS.smartBins.baseline).toBe(42);
      expect(SUSTAINABILITY_METRICS.solarGrid.baseline).toBe(68);
      expect(SUSTAINABILITY_METRICS.waterUsage.baseline).toBe(35);
      expect(SUSTAINABILITY_METRICS.carbonOffset.baseline).toBe(2.4);
    });

    it('should have required properties for each metric', () => {
      Object.values(SUSTAINABILITY_METRICS).forEach((metric) => {
        expect(metric).toHaveProperty('label');
        expect(metric).toHaveProperty('baseline');
        expect(metric).toHaveProperty('unit');
        expect(metric).toHaveProperty('icon');
        expect(typeof metric.label).toBe('string');
        expect(typeof metric.baseline).toBe('number');
      });
    });
  });

  describe('Transit Schedule', () => {
    it('should have all transit types defined', () => {
      expect(TRANSIT_SCHEDULE).toBeDefined();
      expect(TRANSIT_SCHEDULE).toHaveProperty('subway');
      expect(TRANSIT_SCHEDULE).toHaveProperty('shuttle');
      expect(TRANSIT_SCHEDULE).toHaveProperty('taxi');
    });

    it('should have valid transit status values', () => {
      expect(TRANSIT_SCHEDULE.subway.status).toBe('running');
      expect(TRANSIT_SCHEDULE.shuttle.status).toBe('running');
      expect(TRANSIT_SCHEDULE.taxi.status).toBe('available');
    });

    it('should have valid frequency data for scheduled services', () => {
      expect(TRANSIT_SCHEDULE.subway.frequencyPreMatch).toBeGreaterThan(0);
      expect(TRANSIT_SCHEDULE.subway.frequencyPostMatch).toBeGreaterThan(0);
      expect(TRANSIT_SCHEDULE.shuttle.frequencyPreMatch).toBeGreaterThan(0);
    });

    it('should have positive capacity values', () => {
      expect(TRANSIT_SCHEDULE.subway.capacity).toBeGreaterThan(0);
      expect(TRANSIT_SCHEDULE.shuttle.capacity).toBeGreaterThan(0);
    });
  });

  describe('Food Stalls', () => {
    it('should have a non-empty food stalls array', () => {
      expect(FOOD_STALLS).toBeDefined();
      expect(Array.isArray(FOOD_STALLS)).toBe(true);
      expect(FOOD_STALLS.length).toBeGreaterThan(0);
    });

    it('should have all required fields in each food stall', () => {
      FOOD_STALLS.forEach((stall) => {
        expect(stall).toHaveProperty('id');
        expect(stall).toHaveProperty('name');
        expect(stall).toHaveProperty('section');
        expect(stall).toHaveProperty('category');
        expect(stall).toHaveProperty('tags');
        expect(stall).toHaveProperty('waitTimeMin');
        expect(stall).toHaveProperty('description');
        expect(typeof stall.name).toBe('string');
        expect(typeof stall.waitTimeMin).toBe('number');
        expect(Array.isArray(stall.tags)).toBe(true);
      });
    });

    it('should have unique IDs for all food stalls', () => {
      const ids = FOOD_STALLS.map((stall) => stall.id);
      const uniqueIds = new Set(ids);
      expect(uniqueIds.size).toBe(ids.length);
    });

    it('should have non-negative wait times for all stalls', () => {
      FOOD_STALLS.forEach((stall) => {
        expect(stall.waitTimeMin).toBeGreaterThanOrEqual(0);
      });
    });

    it('should have at least one dietary tag per stall', () => {
      FOOD_STALLS.forEach((stall) => {
        expect(stall.tags.length).toBeGreaterThan(0);
      });
    });

    it('should have section IDs matching the expected format', () => {
      FOOD_STALLS.forEach((stall) => {
        // Section IDs should follow the 'node-NNN' format
        expect(stall.section).toMatch(/^node-\d+$/);
      });
    });
  });

  describe('Translations', () => {
    it('should support all required languages', () => {
      expect(TRANSLATIONS).toBeDefined();
      expect(TRANSLATIONS).toHaveProperty('en');
      expect(TRANSLATIONS).toHaveProperty('es');
      expect(TRANSLATIONS).toHaveProperty('hi');
      expect(TRANSLATIONS).toHaveProperty('fr');
      expect(TRANSLATIONS).toHaveProperty('pt');
    });

    it('should have the VENUIX brand name in all language titles', () => {
      expect(TRANSLATIONS.en.title).toContain('VENUIX');
      expect(TRANSLATIONS.es.title).toContain('VENUIX');
      expect(TRANSLATIONS.fr.title).toContain('VENUIX');
      expect(TRANSLATIONS.pt.title).toContain('VENUIX');
    });

    it('should have all required translation keys in English', () => {
      const requiredKeys = [
        'title', 'subtitle', 'fanView', 'staffView', 'gate',
        'security', 'restroom', 'concession', 'section', 'seat',
        'findRoute', 'startLoc', 'endLoc', 'wheelchairFriendly',
        'calculateRoute', 'routeDetails', 'chatPlaceholder',
        'chatbotTitle', 'send', 'language',
      ];
      requiredKeys.forEach((key) => {
        expect(TRANSLATIONS.en).toHaveProperty(key);
        expect(typeof TRANSLATIONS.en[key]).toBe('string');
      });
    });

    it('should have matching keys across all languages', () => {
      const enKeys = Object.keys(TRANSLATIONS.en);
      Object.entries(TRANSLATIONS).forEach(([lang, dict]) => {
        enKeys.forEach((key) => {
          expect(dict).toHaveProperty(key);
        });
      });
    });
  });
});
