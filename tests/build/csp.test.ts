import { cspFor, withCsp } from '../../src/build/csp';

const page = (body: string) =>
  `<!doctype html><html><head><meta charset="UTF-8" /><title>x</title></head><body>${body}</body></html>`;

describe('withCsp', () => {
  it('puts the policy right after <meta charset> and forbids every connection', () => {
    const html = withCsp(page('<script type="module">console.log(1)</script>'));
    expect(html).toMatch(
      /<meta charset="UTF-8" \/>\n {4}<meta http-equiv="Content-Security-Policy"/,
    );
    expect(html).toContain("connect-src 'none'");
    expect(html).toContain("script-src 'sha256-");
  });

  // without it, default-src 'none' refuses every voice message (2026-11-11)
  it('plays media from the device’s own files only (blob:), nothing from outside', () => {
    const policy = cspFor(["'sha256-x'"], []);
    expect(policy).toContain('media-src blob:;');
    expect(policy).not.toMatch(/media-src[^;]*(https?:|\*|'self')/);
  });

  it('refuses a script loaded from outside', () => {
    expect(() => withCsp(page('<script src="https://example.org/x.js"></script>'))).toThrow(
      'The page loads a script from outside',
    );
  });

  it('allows a service worker, manifest and named origins only when asked', () => {
    const policy = cspFor(["'sha256-x'"], [], {
      connect: ['wss://treffpunkt.example'],
      serviceWorker: true,
      manifest: true,
    });
    expect(policy).toContain("worker-src 'self'");
    expect(policy).toContain("manifest-src 'self'");
    expect(policy).toContain('connect-src wss://treffpunkt.example');
    expect(cspFor(["'sha256-x'"], [])).toContain("worker-src 'none'");
    // the calculation worker is a blob made by the page: only `blob:`, never a foreign origin
    expect(
      cspFor(["'sha256-x'"], [], {
        connect: [],
        serviceWorker: false,
        manifest: false,
        arbeiter: true,
      }),
    ).toContain('worker-src blob:;');
    expect(cspFor(["'sha256-x'"], [])).not.toContain('manifest-src');
  });

  it('refuses a page that already carries a policy', () => {
    const html = page('<script>1</script>').replace(
      '<title>',
      '<meta http-equiv="Content-Security-Policy" content="x" /><title>',
    );
    expect(() => withCsp(html)).toThrow('already has a Content-Security-Policy');
  });
});
