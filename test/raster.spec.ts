import { describe, it, expect } from 'vitest';

import { stripForeignObjects } from '../src/export/raster';

describe('stripForeignObjects', () => {

  it('убирает foreignObject (размытие фона Figma), остальное не трогает', () => {
    const svg = '<svg><rect width="1"/>' +
      '<foreignObject x="0" y="0" width="10" height="10"><div xmlns="http://www.w3.org/1999/xhtml" style="backdrop-filter:blur(4px)"></div></foreignObject>' +
      '<g><foreignObject width="1"/></g><path d="M0 0"/></svg>';

    expect(stripForeignObjects(svg)).toBe('<svg><rect width="1"/><g></g><path d="M0 0"/></svg>');
  });
});
