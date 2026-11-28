import React from "react";

interface ResponsiveLoadingVideoProps {
  size?: "xs" | "sm" | "md" | "lg" | "fullscreen";
  className?: string;
  label?: string;
}

export const ResponsiveLoadingVideo: React.FC<ResponsiveLoadingVideoProps> = ({
  size = "md",
  className = "",
  label,
}) => {
  const sizeClasses = {
    xs: "w-8 h-8",
    sm: "w-12 h-12",
    md: "w-28 h-28",
    lg: "w-40 h-40",
    fullscreen: "w-48 h-48",
  }[size];

  const ringSizes = {
    xs: "border-2",
    sm: "border-2",
    md: "border-[3px]",
    lg: "border-4",
    fullscreen: "border-4",
  }[size];

  return (
    <div className={`relative flex flex-col items-center justify-center ${className}`}>
      <div className={`relative ${sizeClasses} flex items-center justify-center`}>
        {/* Outer glowing cyan spinning ring */}
        <div
          className={`absolute inset-0 rounded-full ${ringSizes} border-cyan-500/20 border-t-cyan-400 animate-spin`}
          style={{ animationDuration: "1.2s" }}
        />
        {/* Inner reverse-spinning neon ring */}
        <div
          className={`absolute inset-2 rounded-full ${ringSizes} border-emerald-500/20 border-b-emerald-400 animate-spin`}
          style={{ animationDuration: "1.8s", animationDirection: "reverse" }}
        />
        {/* Central glowing beacon */}
        <div className="w-2.5 h-2.5 rounded-full bg-cyan-400 shadow-[0_0_12px_#00ffff] animate-pulse" />
      </div>

      {label && (
        <span className="mt-3 text-xs font-mono text-cyan-400/80 tracking-widest uppercase animate-pulse">
          {label}
        </span>
      )}
    </div>
  );
};

export default ResponsiveLoadingVideo;
