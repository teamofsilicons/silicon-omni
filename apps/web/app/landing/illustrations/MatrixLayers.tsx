export function ExchangePatterns({ id }: { id: string }) {
  return <>
    <pattern id={id+"blue"} data-hover="" x="-2.5" y="-2.5" width="35" height="30" patternUnits="userSpaceOnUse">
      <path fill="#1946ff" d="M0 5h5v5H0zM20 0h5v5h-5zM15 15h5v5h-5zM30 25h5v5h-5z"/>
      <path fill="#97f8ff" d="M25 10h5v5h-5zM5 20h5v5H5z"/>
    </pattern>
    <pattern id={id+"red"} data-hover="" x="-2.5" y="-2.5" width="35" height="30" patternUnits="userSpaceOnUse">
      <path fill="none" strokeLinecap="round" strokeWidth="5" stroke="#ff5021" d="M2.5 7.5h.01M22.5 2.5h.01M17.5 17.5h.01M32.5 27.5h.01"/>
      <path fill="none" strokeLinecap="round" strokeWidth="5" stroke="#ffba26" d="M27.5 12.5h.01M7.5 22.5h.01"/>
    </pattern>
  </>
}

// The pattern stays registered to the paper. Only the small area revealing it moves.
export function Exchange({ id, clip, color }: { id: string; clip: string; color: string }) {
  return <g data-hover="" className="focus-brush" opacity="0" clipPath={"url(#"+id+clip+")"} fill={"url(#"+id+color+")"}>
    <circle r="86" opacity=".22"/><circle r="63" opacity=".46"/><circle r="36" opacity=".84"/>
  </g>
}

export function Ripple() {
  return <g className="pixel-ripple" data-hover="" fill="none" strokeWidth=".94" transform="scale(5)"/>
}

export function Unveil() {
  return <g className="focus-unveil" data-hover="" fill="none" stroke="white" shapeRendering="crispEdges"
      transform="translate(-2.5 0) scale(5)"/>
}
