import React from 'react';

interface AgevolyIconProps {
  className?: string;
  size?: number | string;
  showContainer?: boolean;
  containerClassName?: string;
  goldColor?: string;
  bgColor?: string;
}

export const AgevolyIcon: React.FC<AgevolyIconProps> = ({
  className = 'w-6 h-6',
  showContainer = true,
  containerClassName = '',
  goldColor = '#C59237',
  bgColor = '#0F1B27'
}) => {
  if (showContainer) {
    return (
      <div 
        className={`relative inline-flex items-center justify-center shrink-0 overflow-hidden rounded-[22%] shadow-sm ${className} ${containerClassName}`}
        style={{ backgroundColor: bgColor }}
        aria-label="Agevoly Logo"
      >
        <svg
          viewBox="0 0 100 100"
          className="w-full h-full"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            fill={goldColor}
            fillRule="evenodd"
            clipRule="evenodd"
            d="M50 21.5 L75.5 72.5 H63.8 L58.3 61.2 H41.7 L36.2 72.5 H24.5 L50 21.5 Z M50 37.8 L56.2 53.2 H43.8 L50 37.8 Z"
          />
        </svg>
      </div>
    );
  }

  return (
    <svg
      viewBox="0 0 100 100"
      className={`shrink-0 ${className}`}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Agevoly A"
    >
      <path
        fill={goldColor}
        fillRule="evenodd"
        clipRule="evenodd"
        d="M50 21.5 L75.5 72.5 H63.8 L58.3 61.2 H41.7 L36.2 72.5 H24.5 L50 21.5 Z M50 37.8 L56.2 53.2 H43.8 L50 37.8 Z"
      />
    </svg>
  );
};
