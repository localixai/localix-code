/**
 * The site the catalogue's page frames show where the native view would be (`page-frame.tsx`): a
 * stranger's page with colours of its own, never the ui's tokens, so the frame shows how the
 * window's bar sits over a page that is not the app's. Static markup, nothing loaded.
 */
export const SITE = `<!doctype html><html style="height:100%"><body style="margin:0;height:100%">
<div style="height:100%;overflow:auto;background:#f7f7f8;color:#1d1d21;font:14px/1.5 -apple-system,system-ui,sans-serif">
  <header style="display:flex;align-items:center;gap:24px;padding:14px 28px;background:#fff;border-bottom:1px solid #e6e6ea">
    <strong style="font-size:15px">Acme Console</strong>
    <nav style="display:flex;gap:18px;color:#5b5b66"><span>Projects</span><span>Billing</span><span style="color:#1d1d21">Settings</span></nav>
  </header>
  <main style="max-width:640px;margin:32px auto;padding:0 28px">
    <h1 style="margin:0 0 4px;font-size:22px">Profile</h1>
    <p style="margin:0 0 24px;color:#5b5b66">How your name and picture show to your team.</p>
    <section style="background:#fff;border:1px solid #e6e6ea;border-radius:10px;padding:20px;display:grid;gap:14px">
      <label style="display:grid;gap:6px">Name<input value="Dana Whitfield" style="font:inherit;padding:8px 10px;border:1px solid #d4d4da;border-radius:6px"></label>
      <label style="display:grid;gap:6px">Email<input value="dana@acme.dev" style="font:inherit;padding:8px 10px;border:1px solid #d4d4da;border-radius:6px"></label>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" checked>Save notifications by email</label>
      <div style="display:flex;justify-content:flex-end;gap:8px">
        <button style="font:inherit;padding:8px 14px;border:1px solid #d4d4da;border-radius:6px;background:#fff">Cancel</button>
        <button id="save" style="font:inherit;padding:8px 14px;border:0;border-radius:6px;background:#e8e8ec;color:#1d1d21">Save Changes</button>
      </div>
    </section>
  </main>
</div></body></html>`
