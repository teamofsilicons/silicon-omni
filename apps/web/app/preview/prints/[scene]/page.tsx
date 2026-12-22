import { prints } from "../../../landing/illustrations/scenes"

export { default, generateMetadata } from "../../silicons/ScenePreview"
export const dynamicParams = false
export const generateStaticParams = () => prints.map(({ id }) => ({ scene: id }))
