import Business from './Business.js';

/**
 * Office Model
 * Shares the unified 'businesses' collection with Business so customer venue
 * discovery and the Office Management Panel operate on the exact same office
 * records, queues, services, and tokens in MongoDB.
 */
const Office = Business;
export default Office;
