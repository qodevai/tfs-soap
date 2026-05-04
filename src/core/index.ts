export { TfvcError, classifyHttpError } from './errors.js';
export {
    HttpClient,
    buildBasicAuthHeader,
    resolveProxyUrl,
} from './httpClient.js';
export type {
    HttpClientOptions,
    HttpRequestOptions,
    HttpResponse,
    HttpBufferResponse,
} from './httpClient.js';
export { SoapClientBase } from './soapClientBase.js';
export { md5Base64 } from './hashing.js';
export {
    extractAttr,
    decodeXmlEntities,
    escapeXmlAttr,
} from './xmlUtils.js';
