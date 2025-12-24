import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as iam from "aws-cdk-lib/aws-iam";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as s3assets from "aws-cdk-lib/aws-s3-assets";
import dedent from "dedent";

const CODESERVER_PORT = 8080
const WIREGUARD_PORT = 51820

export interface InceptionProps extends cdk.StackProps {
  envName: string;
  domain: string;
  git: {
    username: string,
    email: string
  }
  codeServer: {
    password: string;
  }
  clientPeers: Array<{
    name: string;
    publicKey: string;
  }>
}

export class InceptionStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: InceptionProps) {
    super(scope, id, props);

    const vpc = ec2.Vpc.fromLookup(this, "DefaultVpc", {
      isDefault: true,
    });

    const role = new iam.Role(this, "InstanceRole", {
      assumedBy: new iam.ServicePrincipal("ec2.amazonaws.com"),
    });

    role.addManagedPolicy(
      iam.ManagedPolicy.fromManagedPolicyArn(
        this,
        'SSMPolicy',
        'arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore'
      )
    );

    const sg = new ec2.SecurityGroup(this, "InstanceSG", {
      vpc,
      allowAllOutbound: true,
    });

    sg.addIngressRule(
      ec2.Peer.anyIpv4(), ec2.Port.udp(WIREGUARD_PORT),
      "Allow WireGuard"
    );

    sg.addIngressRule(
      ec2.Peer.ipv4("10.10.0.0/24"), ec2.Port.tcp(CODESERVER_PORT),
      "Allow Code Server via WireGuard"
    );

    sg.addIngressRule(
      ec2.Peer.ipv4("10.10.0.0/24"), ec2.Port.tcp(22),
      "Allow SSH via WireGuard"
    );

    const peersConfig = dedent(
      props.clientPeers
        .map(
          (peer, index) => `
          [Peer] # ${peer.name}
          PublicKey = ${peer.publicKey}
          AllowedIPs = 10.10.0.${index + 2}/32
        `
        )
        .join("\n")
    );

    const bootstrapAsset = new s3assets.Asset(this, "BootstrapAsset", {
      path: "assets/bootstrap.sh",
    });

    bootstrapAsset.grantRead(role);

    const userData = ec2.UserData.forLinux();
    userData.addCommands(
      'echo "[BASE SYSTEM SETUP]"',
      "export DEBIAN_FRONTEND=noninteractive",
      "apt update -y",
      "apt upgrade -y",

      'echo "[INSTALL AWS CLI v2]"',
      "apt install -y curl unzip ca-certificates",
      "curl https://awscli.amazonaws.com/awscli-exe-linux-aarch64.zip -o awscliv2.zip",
      "unzip awscliv2.zip",
      "./aws/install --update",

      'echo "[VARIABLES]"',
      `export CODE_SERVER_PASSWORD="${props.codeServer.password}"`,
      `export GIT_USERNAME="${props.git.username}"`,
      `export GIT_EMAIL="${props.git.email}"`,
      "cat << 'EOF' > /tmp/peers.conf",
      peersConfig,
      "EOF",
      'export PEER_BLOCKS="$(cat /tmp/peers.conf)"',
      
      'echo "[BOOTSTRAP]"',
      `aws s3 cp ${bootstrapAsset.s3ObjectUrl} /tmp/bootstrap.sh`,
      "chmod +x /tmp/bootstrap.sh",
      "/tmp/bootstrap.sh",

      'echo "[BOOTSTRAP COMPLETE]"'
    );

    const instance = new ec2.Instance(this, "EC2Instance", {
      vpc,
      instanceType: ec2.InstanceType.of(
        ec2.InstanceClass.T4G,
        ec2.InstanceSize.SMALL
      ),
      machineImage: ec2.MachineImage.genericLinux({ 'us-east-1': 'ami-0071c8c431eea0edb' }),
      securityGroup: sg,
      role,
      userData,
      vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
    });

    const eip = new ec2.CfnEIP(this, "Eip", {
      domain: "vpc",
    });

    new ec2.CfnEIPAssociation(this, "EipAssociation", {
      instanceId: instance.instanceId,
      allocationId: eip.attrAllocationId,
    });

    const zone = route53.HostedZone.fromLookup(this, "HostedZone", {
      domainName: props.domain,
    });

    new route53.ARecord(this, "DnsRecord", {
      zone,
      recordName: `inception.${props.domain}`,
      target: route53.RecordTarget.fromIpAddresses(eip.ref)
    });

    cdk.Tags.of(this).add("CreatedBy", "AWS CDK");
    cdk.Tags.of(this).add("Project", "Inception");
    cdk.Tags.of(this).add("Environment", props.envName);
    
    new cdk.CfnOutput(this, "PublicIP", {
      value: eip.ref,
    });
    
    new cdk.CfnOutput(this, "WireGuardUrl", {
      value: `inception.${props.domain}:${WIREGUARD_PORT}`,
    });

    new cdk.CfnOutput(this, "CodeServeUrlr", {
      value: `10.10.0.1:${CODESERVER_PORT}`,
    });

    new cdk.CfnOutput(this, "WireGuardKey", {
      value: `sudo cat /etc/wireguard/server_public.key`,
    });

    new cdk.CfnOutput(this, "GitKey", {
      value: `sudo cat /home/ubuntu/.ssh/id_ed25519.pub`,
    });

  }
}