import { ArrowDownToLine, FileText, Film, Presentation } from 'lucide-react';
import { FORMAT_LABELS, formatBytes } from '../api';
import type { ExportItem, Format, Lesson, Project } from '../types';

const formatIcons: Record<Format, typeof FileText> = {
  pptx: Presentation,
  'animated-pptx': Presentation,
  pdf: FileText,
  docx: FileText,
  mp4: Film,
  'interactive-zip': Film,
};

interface ExportsViewProps {
  exportsList: ExportItem[];
  projects: Project[];
  lesson: Lesson | null;
  busy: boolean;
  onExportPackage: () => Promise<void>;
  onGoToCreate: () => void;
}

export function ExportsView({
  exportsList,
  projects,
  lesson,
  busy,
  onExportPackage,
  onGoToCreate,
}: ExportsViewProps) {
  return (
    <section className="content-view">
      <div className="view-head">
        <div>
          <div className="eyebrow">DOWNLOADS</div>
          <h1>Exports</h1>
          <p>Real files, stored locally and available for download.</p>
        </div>
        {lesson && (
          <button
            type="button"
            className="primary-btn"
            onClick={() => void onExportPackage()}
            disabled={busy}
          >
            <ArrowDownToLine size={17} /> Export lesson package
          </button>
        )}
      </div>

      {exportsList.length === 0 ? (
        <div className="empty-panel panel">
          <ArrowDownToLine size={28} />
          <b>No exports yet</b>
          <p>Choose outputs in the creation workspace to generate downloadable files.</p>
          <button type="button" className="secondary-btn" onClick={onGoToCreate}>
            Go to Create
          </button>
        </div>
      ) : (
        <div className="export-table panel">
          <div className="export-table-head">
            <span>FILE</span>
            <span>PROJECT</span>
            <span>STATUS</span>
            <span>SIZE</span>
            <span>DOWNLOAD</span>
          </div>
          {exportsList.map((item, index) => {
            const ItemIcon = formatIcons[item.format as Format] || FileText;
            const displayName =
              item.file_name ||
              item.fileName ||
              FORMAT_LABELS[item.format as Format] ||
              item.format;

            return (
              <div
                key={item.id || `${item.project_id || 'exp'}-${item.format}-${index}`}
                className="export-row"
              >
                <div className="file-cell">
                  <span className="file-icon">
                    <ItemIcon size={17} />
                  </span>
                  <span>
                    <b>{displayName}</b>
                    <small>{new Date(item.created_at || Date.now()).toLocaleString()}</small>
                  </span>
                </div>
                <span className="project-cell">
                  {projects.find((p) => p.id === item.project_id)?.title || 'StudyStein lesson'}
                </span>
                <span className={`status-badge ${item.status}`}>
                  {item.status === 'complete'
                    ? 'Ready'
                    : item.status === 'failed'
                      ? 'Failed'
                      : 'Preparing'}
                </span>
                <span className="size-cell">{formatBytes(item.byte_size ?? item.bytes)}</span>
                {item.status === 'complete' && item.id ? (
                  <a className="download-link" href={`/api/exports/${item.id}/download`} download>
                    <ArrowDownToLine size={16} /> Download
                  </a>
                ) : (
                  <span className="export-error" title={item.error}>
                    {item.error || 'Unavailable'}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
