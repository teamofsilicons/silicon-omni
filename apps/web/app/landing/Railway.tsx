"use client"

import { useEffect, useRef } from "react"
import { usePluginSelection } from "./PluginRadio"

const position = (fraction: number) => `translateX(${fraction * 100}%)`

export function Railway({ motion }: { motion: boolean }) {
  const { selected } = usePluginSelection()
  const train = useRef<HTMLDivElement>(null)
  const lastPosition = useRef<number | null>(null)

  useEffect(() => {
    const car = train.current
    if (!motion || !car?.animate) {
      lastPosition.current = null
      return
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")
    const station = Number(getComputedStyle(car).getPropertyValue("--station")) / 5
    let trip: Animation | undefined

    function stop() {
      if (trip) {
        trip.onfinish = null
        trip.cancel()
        trip = undefined
      }
    }

    // Percentages keep the train on the rails across resizes. A selection
    // redirects the current trip without changing the user's chosen plugin.
    const travel = (from: number, to: number, express = false) => {
      stop()
      const distance = Math.abs(to - from)
      trip = car.animate({ transform: [position(from), position(to)] }, {
        duration: express ? 350 + distance * 1050 : 14000 * distance,
        easing: express ? "ease-in-out" : "cubic-bezier(.35,0,.65,1)",
        fill: "forwards",
      })
      trip.onfinish = () => travel(to, to === 1 ? 0 : 1)
    }

    function start() {
      if (reduced.matches) {
        lastPosition.current = null
        stop()
        return
      }
      const from = lastPosition.current ?? station
      lastPosition.current = null
      if (Math.abs(from - station) > .005) travel(from, station, true)
      else travel(station, station === 1 ? 0 : 1)
    }

    start()
    reduced.addEventListener("change", start)
    return () => {
      reduced.removeEventListener("change", start)
      if (!trip) return
      const track = car.parentElement?.getBoundingClientRect()
      lastPosition.current = track?.width && !reduced.matches
        ? (car.getBoundingClientRect().left - track.left) / track.width
        : null
      stop()
    }
  }, [motion, selected])

  return <div className="railway" aria-hidden>
    <div className="track">
      <div className="train" ref={train}>
        <img src="/landing/train.svg" width="168" height="22" alt="" />
      </div>
    </div>
  </div>
}
