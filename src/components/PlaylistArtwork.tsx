import React, { useMemo, useState } from 'react';
import { Music2 } from 'lucide-react';
import type { Playlist } from '../types/music';

interface ArtworkImageProps {
  src?: string;
  alt: string;
  className?: string;
}

export const ArtworkImage: React.FC<ArtworkImageProps> = ({ src, alt, className = '' }) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-neutral-200 to-neutral-300 dark:from-neutral-800 dark:to-neutral-900 text-neutral-500 dark:text-neutral-400 ${className}`}
        aria-label={alt}
      >
        <Music2 className="w-1/3 h-1/3 opacity-60" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
};

interface PlaylistArtworkProps {
  playlist: Playlist;
  className?: string;
  rounded?: string;
}

/**
 * Renders a 2x2 collage combining 4 random track thumbnails from the playlist.
 */
export const PlaylistArtwork: React.FC<PlaylistArtworkProps> = ({
  playlist,
  className = 'w-full aspect-square',
  rounded = 'rounded-xl',
}) => {
  const tiles = useMemo(() => {
    if (playlist.collageThumbs && playlist.collageThumbs.length === 4) {
      return playlist.collageThumbs;
    }
    const valid = Array.from(
      new Set(playlist.tracks.map((t) => t.thumbnail).filter(Boolean))
    );
    if (valid.length === 0) return [];
    const out: string[] = [];
    for (let i = 0; i < 4; i++) {
      out.push(valid[i % valid.length]);
    }
    return out;
  }, [playlist.collageThumbs, playlist.tracks]);

  if (tiles.length === 0) {
    return (
      <div
        className={`${className} ${rounded} overflow-hidden flex items-center justify-center bg-gradient-to-br from-[#FA243C]/20 via-neutral-200 to-neutral-300 dark:from-[#FA243C]/30 dark:via-neutral-900 dark:to-black border border-black/5 dark:border-white/10`}
      >
        <Music2 className="w-10 h-10 text-[#FA243C]" />
      </div>
    );
  }

  return (
    <div
      className={`${className} ${rounded} overflow-hidden grid grid-cols-2 grid-rows-2 gap-0 bg-neutral-900 border border-black/5 dark:border-white/10 shadow-sm`}
    >
      {tiles.map((url, idx) => (
        <ArtworkImage
          key={`${url}-${idx}`}
          src={url}
          alt={`${playlist.name} cover ${idx + 1}`}
          className="w-full h-full"
        />
      ))}
    </div>
  );
};
