/**
 * Global Platform Limits & Timer Configurations
 * Room duration is selected per room. Zero is the explicit unlimited option;
 * empty rooms are still destroyed after ten minutes by the server lifecycle sweep.
 */

export const FREE_TIER_ROOM_TIMER_SECONDS = 120; // Legacy fallback for older room records
export const VIP_TIER_ROOM_TIMER_SECONDS = 3600; // 1 hour (3600 seconds) for VIP tier
export const PRO_TIER_ROOM_TIMER_SECONDS = 21600; // 6 hours (21600 seconds) for Pro tier

export const FREE_TIER_DAILY_MEDIA_LIMIT = 2;
export const VIP_TIER_DAILY_MEDIA_LIMIT = 15;
