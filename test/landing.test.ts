import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import HomePage from '../src/app/page';

describe('public handoff page', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('opens with a labeled fictional paper example and links to the real workspace', () => {
    const page = renderToStaticMarkup(React.createElement(HomePage));
    for (const text of ['Ejemplo ficticio', '19 de 21 casilleros marcados', 'href="#crear-hoja"', 'id="crear-hoja"']) {
      expect(page.includes(text), text).toBe(true);
    }
    expect(page.includes('Datos en tu dispositivo')).toBe(false);
  });

  it('keeps the original photo intake reachable on the home page', () => {
    const page = renderToStaticMarkup(React.createElement(HomePage));
    expect(page.includes('type="file"')).toBe(true);
  });
});
