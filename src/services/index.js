/**
 * The D1 data layer.
 *
 * `./services` used to resolve straight to GenericDataService.js, so D1Client
 * -- the adapter GenericDataService requires and which nothing implemented --
 * had nowhere to be exported from. This index is a superset of what that file
 * exported, so existing imports keep working.
 */

export { GenericDataService, createDataService } from './GenericDataService.js';
export { D1Client } from './D1Client.js';
