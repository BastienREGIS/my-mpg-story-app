"use server"

import { getGazetteAdminId } from "@/lib/gazettes"

export async function checkAdminAccess() {
  return Boolean(await getGazetteAdminId())
}
