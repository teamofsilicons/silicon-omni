"use client"

import { useLayoutEffect, useRef } from "react"
import { choices } from "./agents"
import { usePluginSelection } from "./PluginRadio"

const lastStop = choices.length - 1
const position = (stop: number) => `translateX(${stop / lastStop * 100}%)`

export function Railway({ motion }: { motion: boolean }) {
  const { selected, select } = usePluginSelection()
  const railway = useRef<HTMLDivElement>(null)
  const train = useRef<HTMLDivElement>(null)
  const lastPosition = useRef<number | null>(null)
  const direction = useRef(1)

  useLayoutEffect(() => {
    const scene = railway.current
    const car = train.current
    if (!motion || !scene || !car?.animate) {
      lastPosition.current = null
      return
    }

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")
    const station = choices.findIndex(choice => choice.id === selected)
    if (station === 0) direction.current = 1
    if (station === lastStop) direction.current = -1
    const next = station + direction.current
    let trip: Animation | undefined
    let visible = false
    let approachingSelection = false

    function stop() {
      if (!trip) return
      trip.onfinish = null
      trip.cancel()
      trip = undefined
    }

    // Only pause automatic departures. A manual pick still needs to reach
    // its stop when the user changes the selection from the setup guide.
    function updatePlayback() {
      if (!trip || approachingSelection || trip.playState === "finished") return
      if (!visible || document.hidden || document.activeElement?.closest(".choices, .handoff, .switches:has(:focus-visible)")) trip.pause()
      else trip.play()
    }

    // A finished leg is the clock for both the selected stop and the next leg.
    // A manual choice takes an express route and holds there before continuing.
    const start = () => {
      stop()
      const from = lastPosition.current ?? station
      lastPosition.current = null
      if (reduced.matches) return
      const distance = Math.abs(from - station)
      const redirect = distance > .02
      approachingSelection = redirect
      const depart = () => {
        stop()
        approachingSelection = false
        trip = car.animate({ transform: [position(station), position(next)] }, {
          duration: 2800, delay: redirect ? 5000 : 0, fill: "both",
        })
        trip.onfinish = () => select(choices[next].id)
        updatePlayback()
      }
      if (redirect) {
        trip = car.animate({ transform: [position(from), position(station)] }, {
          duration: 350 + distance * 210, easing: "ease-in-out", fill: "both",
        })
        trip.onfinish = depart
      } else depart()
    }

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.intersectionRatio >= .25
      updatePlayback()
    }, { threshold: .25 })
    observer.observe(scene)
    start()
    reduced.addEventListener("change", start)
    document.addEventListener("visibilitychange", updatePlayback)
    document.addEventListener("focusin", updatePlayback)
    document.addEventListener("focusout", updatePlayback)
    return () => {
      observer.disconnect()
      reduced.removeEventListener("change", start)
      document.removeEventListener("visibilitychange", updatePlayback)
      document.removeEventListener("focusin", updatePlayback)
      document.removeEventListener("focusout", updatePlayback)
      const track = car.parentElement?.getBoundingClientRect()
      lastPosition.current = trip && track?.width
        ? (car.getBoundingClientRect().left - track.left) / track.width * lastStop
        : null
      stop()
    }
  }, [motion, selected, select])

  return <div className="railway" ref={railway} aria-hidden>
    <div className="track">
      <div className="train" ref={train}>
        <img src="/landing/train.svg" width="168" height="22" alt="" />
      </div>
    </div>
  </div>
}
