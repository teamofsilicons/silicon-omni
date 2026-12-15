"use client"

import { useState } from "react"

export function OrganizationLogo({ name, logo }: { name: string; logo?: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <span className="org-logo" aria-hidden="true">
      {!logo || failed ? name.trim().slice(0, 1).toUpperCase() :
        <img src={logo} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />}
    </span>
  )
}
