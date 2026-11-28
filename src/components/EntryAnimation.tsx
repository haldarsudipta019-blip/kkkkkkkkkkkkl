import React, { useState, useEffect, useRef } from "react";
import ResponsiveLoadingVideo from "./ResponsiveLoadingVideo";

interface EntryAnimationProps {
  onComplete: () => void;
  onReveal?: () => void;
}

export default function EntryAnimation({ onComplete, onReveal }: EntryAnimationProps) {
  const [isFadingOut, setIsFadingOut] = useState(false);
  const [isDone, setIsDone] = useState(() => {
    try {
      return typeof window !== "undefined" && sessionStorage.getItem("phantom_vault_seen") === "true";
    } catch (e) {
      return false;
    }
  });

  const onCompleteRef = useRef(onComplete);
  const onRevealRef = useRef(onReveal);

  useEffect(() => {
    onCompleteRef.current = onComplete;
    onRevealRef.current = onReveal;
  }, [onComplete, onReveal]);

  useEffect(() => {
    // Lock body overflow during intro animation
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const isSeenInStorage = () => {
      try {
        return typeof window !== "undefined" && sessionStorage.getItem("phantom_vault_seen") === "true";
      } catch (e) {
        return false;
      }
    };

    const markSeenInStorage = () => {
      try {
        sessionStorage.setItem("phantom_vault_seen", "true");
      } catch (e) {}
    };

    if (isSeenInStorage()) {
      setIsDone(true);
      document.body.style.overflow = originalOverflow;
      if (onRevealRef.current) onRevealRef.current();
      onCompleteRef.current();
      return;
    }

    let prefersReduced = false;
    try {
      prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (e) {}

    if (prefersReduced) {
      markSeenInStorage();
      if (onRevealRef.current) onRevealRef.current();
      onCompleteRef.current();
      setIsDone(true);
      document.body.style.overflow = originalOverflow;
      return;
    }

    // Sequence timing for the intro MP4 video loading screen
    const revealTimer = setTimeout(() => {
      if (onRevealRef.current) onRevealRef.current();
    }, 2100);

    const fadeTimer = setTimeout(() => {
      setIsFadingOut(true);
    }, 2300);

    const completeTimer = setTimeout(() => {
      markSeenInStorage();
      document.body.style.overflow = originalOverflow;
      onCompleteRef.current();
      setIsDone(true);
    }, 2800);

    return () => {
      clearTimeout(revealTimer);
      clearTimeout(fadeTimer);
      clearTimeout(completeTimer);
      document.body.style.overflow = originalOverflow;
    };
  }, []);

  if (isDone) {
    return null;
  }

  return (
    <div
      id="entry-animation-overlay"
      className={`fixed inset-0 w-full h-full z-[99999] bg-[#000000] flex items-center justify-center select-none pointer-events-none transition-opacity duration-500 ease-out p-4 ${
        isFadingOut ? "opacity-0" : "opacity-100"
      }`}
    >
      <ResponsiveLoadingVideo size="fullscreen" className="w-full h-full" />
    </div>
  );
}
