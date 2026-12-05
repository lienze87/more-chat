import {parseChromiumMajor} from '../../src/features/files/webviewVersion';

describe('parseChromiumMajor', () => {
  it('reads the Chromium major from an Android WebView UA', () => {
    expect(
      parseChromiumMajor(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36',
      ),
    ).toBe(131);
  });

  it('supports Chromium and older versions', () => {
    expect(parseChromiumMajor('Chromium/120.0.1')).toBe(120);
    expect(parseChromiumMajor('Chrome/90.0.4430.91')).toBe(90);
  });

  it('returns null when the UA has no Chrome version', () => {
    expect(
      parseChromiumMajor(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
      ),
    ).toBeNull();
    expect(parseChromiumMajor('')).toBeNull();
  });
});
