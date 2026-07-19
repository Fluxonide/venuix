/**
 * @fileoverview Unit tests for the Stadium Parking System.
 * Validates parking configuration, mock data generation, XSS prevention,
 * and occupancy status classification.
 * @module tests/parking
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

// Mock DOMPurify since it requires a real JSDOM window to initialize in Node environments
vi.mock('dompurify', () => ({
  default: {
    sanitize: (html) => html
  }
}));

import {
  StadiumParkingManager,
  PARKING_CONFIG,
  OCCUPANCY_FULL_THRESHOLD,
  OCCUPANCY_BUSY_THRESHOLD,
} from '../js/parking.js';

// Mock the DOM for Node.js test environment
global.document = {
  getElementById: (id) => ({
    addEventListener: () => {},
    classList: { add: () => {}, remove: () => {}, toggle: () => {} },
    innerHTML: '',
  }),
  addEventListener: () => {},
  createElement: () => ({
    classList: { add: () => {}, remove: () => {}, toggle: () => {} },
    style: {},
    innerHTML: '',
    className: '',
  }),
  head: { appendChild: () => {} },
};

global.maplibregl = {
  Map: class {
    flyTo() {}
  },
  Marker: class {
    setLngLat() {
      return this;
    }
    setPopup() {
      return this;
    }
    addTo() {}
  },
  Popup: class {
    setHTML() {
      return this;
    }
  },
};

describe('Stadium Parking System', () => {
  /** @type {StadiumParkingManager} */
  let manager;

  beforeEach(() => {
    manager = new StadiumParkingManager();
  });

  describe('Configuration', () => {
    it('should have a valid PARKING_CONFIG with parking lots defined', () => {
      expect(PARKING_CONFIG).toBeDefined();
      expect(PARKING_CONFIG.LOTS.length).toBeGreaterThan(0);
      expect(manager.data.length).toBe(PARKING_CONFIG.LOTS.length);
    });

    it('should define valid map configuration constants', () => {
      expect(PARKING_CONFIG.MAP_STYLE).toContain('http');
      expect(PARKING_CONFIG.STADIUM_CENTER_LNG_LAT).toHaveLength(2);
      expect(PARKING_CONFIG.DEFAULT_ZOOM).toBeGreaterThan(0);
      expect(PARKING_CONFIG.FOCUS_ZOOM).toBeGreaterThan(PARKING_CONFIG.DEFAULT_ZOOM);
    });

    it('should export occupancy threshold constants', () => {
      expect(OCCUPANCY_FULL_THRESHOLD).toBe(0.9);
      expect(OCCUPANCY_BUSY_THRESHOLD).toBe(0.75);
      expect(OCCUPANCY_FULL_THRESHOLD).toBeGreaterThan(OCCUPANCY_BUSY_THRESHOLD);
    });

    it('should ensure all parking lots have required fields', () => {
      PARKING_CONFIG.LOTS.forEach((lot) => {
        expect(lot).toHaveProperty('id');
        expect(lot).toHaveProperty('name');
        expect(lot).toHaveProperty('lat');
        expect(lot).toHaveProperty('lng');
        expect(lot).toHaveProperty('maxCapacity');
        expect(lot).toHaveProperty('price');
        expect(lot.maxCapacity).toBeGreaterThan(0);
      });
    });

    it('should have unique IDs for all parking lots', () => {
      const ids = PARKING_CONFIG.LOTS.map((lot) => lot.id);
      const uniqueIds = new Set(ids);
      expect(uniqueIds.size).toBe(ids.length);
    });
  });

  describe('Mock Occupancy Data Generation', () => {
    it('should generate occupancy data with all required properties', () => {
      const lot = manager.data[0];
      expect(lot).toHaveProperty('occupied');
      expect(lot).toHaveProperty('available');
      expect(lot).toHaveProperty('occPercent');
      expect(lot).toHaveProperty('status');
      expect(lot).toHaveProperty('statusColor');
      expect(lot).toHaveProperty('barColor');
      expect(lot).toHaveProperty('pinColor');
    });

    it('should ensure occupied + available equals maxCapacity', () => {
      manager.data.forEach((lot) => {
        expect(lot.occupied + lot.available).toBe(lot.maxCapacity);
      });
    });

    it('should generate occupancy percentages within valid range (0-100)', () => {
      manager.data.forEach((lot) => {
        expect(lot.occPercent).toBeGreaterThanOrEqual(0);
        expect(lot.occPercent).toBeLessThanOrEqual(100);
      });
    });

    it('should assign valid status colors matching status', () => {
      manager.data.forEach((lot) => {
        if (lot.status === 'Full') {
          expect(lot.statusColor).toContain('red');
          expect(lot.barColor).toContain('red');
        } else if (lot.status === 'Busy') {
          expect(lot.statusColor).toContain('amber');
          expect(lot.barColor).toContain('amber');
        } else {
          expect(lot.statusColor).toContain('emerald');
          expect(lot.barColor).toContain('emerald');
        }
      });
    });
  });

  describe('XSS Prevention', () => {
    it('should escape HTML entities to prevent DOM-based XSS', () => {
      const maliciousInput = '<script>alert("xss")</script>';
      const escaped = manager._escapeHTML(maliciousInput);

      expect(escaped).not.toContain('<script>');
      expect(escaped).toContain('&lt;script&gt;');
    });

    it('should handle non-string inputs gracefully', () => {
      expect(manager._escapeHTML(42)).toBe('42');
      expect(manager._escapeHTML(null)).toBe('null');
    });

    it('should escape all dangerous characters', () => {
      const input = '&<>"\' test';
      const escaped = manager._escapeHTML(input);
      expect(escaped).toContain('&amp;');
      expect(escaped).toContain('&lt;');
      expect(escaped).toContain('&gt;');
      expect(escaped).toContain('&quot;');
      expect(escaped).toContain('&#39;');
    });
  });

  describe('Status Classification', () => {
    it('should classify lots with >90% occupancy as Full', () => {
      const highOccLots = manager.data.filter(
        (lot) => lot.occPercent / 100 > OCCUPANCY_FULL_THRESHOLD
      );
      highOccLots.forEach((lot) => {
        expect(lot.status).toBe('Full');
      });
    });

    it('should classify lots with 75-90% occupancy as Busy', () => {
      const busyLots = manager.data.filter((lot) => {
        const pct = lot.occPercent / 100;
        return pct > OCCUPANCY_BUSY_THRESHOLD && pct <= OCCUPANCY_FULL_THRESHOLD;
      });
      busyLots.forEach((lot) => {
        expect(lot.status).toBe('Busy');
      });
    });
  });
});
