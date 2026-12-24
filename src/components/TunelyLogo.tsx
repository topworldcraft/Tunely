import React from 'react';

interface TunelyLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

export const TunelyLogo: React.FC<TunelyLogoProps> = ({
  size = 28,
  showWordmark = true,
  className = '',
}) => {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0 ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0 rounded-[22%] shadow-sm"
      >
        <defs>
          <linearGradient id="tunelyMarkGrad" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FF3B5C" />
            <stop offset="55%" stopColor="#FA243C" />
            <stop offset="100%" stopColor="#C8102E" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="15" fill="url(#tunelyMarkGrad)" />
        <path
          d="M44 16L25.5 19.75C24.25 20.002 23.375 21.096 23.375 22.364V40.312C22.273 39.645 20.931 39.312 19.5 39.437C16.324 39.715 13.938 42.123 14.188 44.937C14.438 47.752 17.199 49.778 20.375 49.5C23.361 49.239 25.661 47.102 25.875 44.5V27.975L41.625 24.775V36.687C40.523 36.02 39.181 35.687 37.75 35.812C34.574 36.09 32.188 38.498 32.438 41.312C32.688 44.127 35.449 46.153 38.625 45.875C41.611 45.614 43.911 43.477 44.125 40.875V18.614C44.125 17.048 45.536 15.689 44 16Z"
          fill="#FFFFFF"
        />
      </svg>
      {showWordmark && (
        <span className="font-display text-lg font-bold tracking-tight text-neutral-950 dark:text-white">
          Tunely
        </span>
      )}
    </span>
  );
};
