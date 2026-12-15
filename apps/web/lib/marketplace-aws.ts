import { awsCredentialsProvider } from "@vercel/oidc-aws-credentials-provider"

// Non-secret CloudFormation outputs. Only the production deployment can assume the role.
const production = process.env.VERCEL_ENV === "production"
// AWS_ROLE_ARN belongs to the separate model registry on this host.
const role = process.env.OMNI_STORE_ROLE_ARN || (production && "arn:aws:iam::234951665042:role/omni-plugin-store-StoreRole-Tk8VQB1D4rD5")
export const storeBucket = process.env.OMNI_STORE_BUCKET || (production && "omni-plugin-store-234951665042-us-east-1")
export const embeddingFunction = process.env.OMNI_EMBED_FUNCTION || (production && "omni-plugin-store-embed")
export const aws = {
  region: process.env.OMNI_STORE_REGION || "us-east-1",
  maxAttempts: 2,
  ...(role ? { credentials: awsCredentialsProvider({ roleArn: role, clientConfig: { region: "us-east-1" } }) } : {}),
}
