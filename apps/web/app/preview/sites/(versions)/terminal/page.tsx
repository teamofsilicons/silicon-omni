import { Tree } from "./outputs"
import { Terminal } from "./Terminal"
import "./terminal.css"

export default function TerminalSite() {
  return <div className="site-terminal">
    <Terminal />
    <footer>
      <Tree />
      <p className="status"><a href="#start">silicon omni</a><a href="#get-started">get started</a></p>
    </footer>
  </div>
}
