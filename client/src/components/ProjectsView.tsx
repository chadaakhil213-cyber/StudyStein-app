import { ArrowUpRight, BookOpen, Clock3, FolderOpen, WandSparkles } from 'lucide-react';
import type { Project } from '../types';

interface ProjectsViewProps {
  projects: Project[];
  onNewLesson: () => void;
  onLoadProject: (id: string) => Promise<void>;
}

export function ProjectsView({ projects, onNewLesson, onLoadProject }: ProjectsViewProps) {
  return (
    <section className="content-view">
      <div className="view-head">
        <div>
          <div className="eyebrow">YOUR WORK</div>
          <h1>My Projects</h1>
          <p>Lessons you’ve created on this device.</p>
        </div>
        <button type="button" className="primary-btn" onClick={onNewLesson}>
          <WandSparkles size={17} /> New lesson
        </button>
      </div>

      {projects.length === 0 ? (
        <div className="empty-panel panel">
          <FolderOpen size={28} />
          <b>No projects yet</b>
          <p>Generate a lesson and it will be saved here automatically.</p>
          <button type="button" className="secondary-btn" onClick={onNewLesson}>
            Start a lesson
          </button>
        </div>
      ) : (
        <div className="project-grid">
          {projects.map((p) => (
            <button
              type="button"
              key={p.id}
              className="project-card panel"
              onClick={() => void onLoadProject(p.id)}
            >
              <div className="project-icon">
                <BookOpen size={19} />
              </div>
              <span className="project-status">{p.status || 'saved'}</span>
              <h3>{p.title}</h3>
              <p>
                {[p.subject, p.grade ? `Grade ${p.grade}` : null, p.curriculum]
                  .filter(Boolean)
                  .join(' · ') || 'Lesson draft'}
              </p>
              <div className="project-foot">
                <span>
                  <Clock3 size={13} /> Updated{' '}
                  {new Date(p.updatedAt || p.updated_at || p.created_at || Date.now()).toLocaleDateString()}
                </span>
                <ArrowUpRight size={16} />
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
