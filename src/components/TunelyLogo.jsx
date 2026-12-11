import React from 'react';
import { Music2 } from 'lucide-react';

export function TunelyLogo({ size = 30 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ flexShrink: 0 }}
    >
      <defs>
        <linearGradient id="tunelyLogoGrad" x1="0" y1="0" x2="512" y2="512" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF3B5C" />
          <stop offset="55%" stopColor="#FA233B" />
          <stop offset="100%" stopColor="#D70022" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="115" fill="url(#tunelyLogoGrad)" />
      <path
        d="M114 218C104 244 104 274 114 300"
        stroke="rgba(255,255,255,0.48)"
        strokeWidth="20"
        strokeLinecap="round"
      />
      <path
        d="M398 200C412 238 412 280 398 318"
        stroke="rgba(255,255,255,0.48)"
        strokeWidth="20"
        strokeLinecap="round"
      />
      <path
        d="M342 114L204 146C194 148.5 187 157.5 187 167.8V326.5C176.5 320.2 163.5 317.5 150 320.2C125.5 325.1 109.5 346.5 114.2 368C118.9 389.5 142.5 403 167 398.1C189.2 393.7 205 375.5 205 355.2V225.5L326 197.5V294.5C315.5 288.2 302.5 285.5 289 288.2C264.5 293.1 248.5 314.5 253.2 336C257.9 357.5 281.5 371 306 366.1C328.2 361.7 344 343.5 344 323.2V127.5C344 119 337.5 113 342 114Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

export function PlaylistArt({ covers = [], tracks = [], size = '100%', radius = 10 }) {
  const artList =
    covers && covers.length > 0
      ? covers
      : tracks
          .map((t) => t?.artwork)
          .filter(Boolean)
          .slice(0, 4);

  if (artList.length >= 4) {
    return (
      <div
        className="collage-grid"
        style={{ width: size, height: size, borderRadius: radius }}
      >
        {artList.slice(0, 4).map((src, i) => (
          <img key={i} src={src} alt="" loading="lazy" />
        ))}
      </div>
    );
  }

  if (artList.length > 0) {
    return (
      <img
        src={artList[0]}
        alt=""
        style={{
          width: size,
          height: size,
          borderRadius: radius,
          objectFit: 'cover',
          display: 'block',
        }}
      />
    );
  }

  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: 'var(--bg-tertiary)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: 'var(--text-secondary)',
      }}
    >
      <Music2 size={28} />
    </div>
  );
}
