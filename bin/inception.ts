import * as cdk from 'aws-cdk-lib/core';
import { InceptionStack } from '../lib/inception-stack';
import * as fs from 'fs'
import * as path from 'path'

const app = new cdk.App();

const envName = app.node.tryGetContext("env")
const props = getProps(envName)

new InceptionStack(app, `InceptionStack-${props.envName}`, {
    env: {
        account: process.env.CDK_DEFAULT_ACCOUNT,
        region: process.env.CDK_DEFAULT_REGION,
    },
    ...props,
});

function getProps(envName: string) {
    const propsPath = path.resolve(__dirname, `../props/${envName}.json`)

    if (!fs.existsSync(propsPath))
        throw new Error(`Env not found: ${envName}`)

    const props = JSON.parse(fs.readFileSync(propsPath, 'utf-8'))

    return {
        envName: envName.toUpperCase(),
        ...props
    }
}
