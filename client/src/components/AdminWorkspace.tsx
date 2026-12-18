import { ShieldAlert } from 'lucide-react';

export function AdminWorkspace() {
  return (
    <section className="content-view">
      <div className="view-head">
        <div>
          <div className="eyebrow">ADMINISTRATION</div>
          <h1>Admin</h1>
          <p>Platform administration workspace status.</p>
        </div>
      </div>
      <div className="empty-panel panel admin-placeholder">
        <ShieldAlert size={34} />
        <b>Not Configured Yet</b>
        <p>
          Administrative governance, organization billing, and institution controls are intentionally not configured in this release.
        </p>
      </div>
    </section>
  );
}
