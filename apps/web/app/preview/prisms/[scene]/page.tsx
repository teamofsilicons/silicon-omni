import { prisms } from "../../../landing/illustrations/scenes"

export { default, generateMetadata } from "../../silicons/ScenePreview"
export const dynamicParams = false
export const generateStaticParams = () => prisms.map(({ id }) => ({ scene: id }))
