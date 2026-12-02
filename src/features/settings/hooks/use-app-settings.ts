"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_APP_SETTINGS, getAppSettings, subscribeToAppSettings } from "../services/app-settings.service";

export function useAppSettings() {
  return useSyncExternalStore(subscribeToAppSettings, getAppSettings, () => DEFAULT_APP_SETTINGS);
}
