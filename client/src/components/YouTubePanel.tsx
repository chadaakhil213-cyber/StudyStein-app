import { ArrowUpRight, LoaderCircle, Search, ShieldCheck, Youtube } from 'lucide-react';
import type { VideoResult } from '../types';

interface YouTubePanelProps {
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  videos: VideoResult[];
  videoBusy: boolean;
  videoError: string;
  onSearch: () => Promise<void>;
}

export function YouTubePanel({
  searchQuery,
  setSearchQuery,
  videos,
  videoBusy,
  videoError,
  onSearch,
}: YouTubePanelProps) {
  return (
    <section className="youtube-panel panel">
      <div className="side-section-head">
        <div className="yt-icon">
          <Youtube size={17} />
        </div>
        <div>
          <h2>Video discovery</h2>
          <p>Find existing educational videos.</p>
        </div>
        <span className="official-tag">OFFICIAL API</span>
      </div>
      <div className="search-row">
        <label className="visually-hidden" htmlFor="video-search">
          Search educational videos
        </label>
        <input
          id="video-search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void onSearch();
          }}
          placeholder="Search a topic…"
        />
        <button
          type="button"
          aria-label="Search YouTube"
          disabled={videoBusy || searchQuery.trim().length < 2}
          onClick={() => void onSearch()}
        >
          {videoBusy ? <LoaderCircle className="spin" size={17} /> : <Search size={17} />}
        </button>
      </div>
      {videoError && (
        <p className="inline-error" role="alert">
          {videoError}
        </p>
      )}
      {videos.length > 0 && (
        <div className="video-list">
          {videos.map((video) => (
            <a
              key={video.id}
              className="video-result"
              href={video.url}
              target="_blank"
              rel="noreferrer"
            >
              {video.thumbnail && <img src={video.thumbnail} alt="" />}
              <span>
                <b>{video.title}</b>
                <small>{video.channel}</small>
              </span>
              <ArrowUpRight size={14} />
            </a>
          ))}
        </div>
      )}
      <div className="yt-note">
        <ShieldCheck size={13} /> Real results only · no invented links
      </div>
    </section>
  );
}
