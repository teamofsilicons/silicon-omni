import { scenes } from "../../../landing/illustrations/scenes"

export { default, generateMetadata } from "../../silicons/ScenePreview"
export const dynamicParams = false
export const generateStaticParams = () => scenes.map(({ id }) => ({ scene: id }))
