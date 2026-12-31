declare module '*.wgsl' {
  const content: string;
  export default content;
}

declare module '*.wgsl?raw' {
  const content: string;
  export default content;
}

declare module '*.woff2?url' {
  const url: string;
  export default url;
}
