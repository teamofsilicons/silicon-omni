import { encore } from "../../../landing/illustrations/scenes"

export { default, generateMetadata } from "../../silicons/ScenePreview"
export const dynamicParams = false
export const generateStaticParams = () => encore.map(({ id }) => ({ scene: id }))
