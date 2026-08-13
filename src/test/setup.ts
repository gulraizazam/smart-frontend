import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

// jsdom doesn't implement scrollIntoView — stub so rAF callbacks that
// call it (e.g. focus-into-view in cashflow-movements) don't throw.
if (!HTMLElement.prototype.scrollIntoView) {
  HTMLElement.prototype.scrollIntoView = vi.fn();
}

// jsdom's Blob is missing `stream()`, which `new Response(new Blob(...))`
// calls internally under recent undici/whatwg-fetch. Without this, tests
// that build a Response from a Blob (plan-api PDF download, attachment
// gallery previews, etc.) throw `TypeError: object.stream is not a function`.
// Return a minimal ReadableStream over the Blob's bytes — enough for
// Response.body consumers even if the tests never actually read it.
if (typeof Blob !== 'undefined' && typeof (Blob.prototype as unknown as { stream?: unknown }).stream !== 'function') {
  (Blob.prototype as unknown as { stream: () => ReadableStream }).stream = function () {
    const blob = this as Blob;
    return new ReadableStream({
      async start(controller) {
        controller.enqueue(new Uint8Array(await blob.arrayBuffer()));
        controller.close();
      },
    });
  };
}
