/**
 * Deployment Orchestration Framework
 * 
 * Public API for orchestrating Cloudflare Workers deployments with support for:
 * - Single service deployments
 * - Multi-domain portfolio deployments
 * - Enterprise deployments with HA, DR, and compliance
 * - Unified orchestration with capability composition
 * 
 * @module orchestration
 */

export { BaseDeploymentOrchestrator } from './BaseDeploymentOrchestrator.js';
export { SingleServiceOrchestrator } from './SingleServiceOrchestrator.js';
export { PortfolioOrchestrator } from './PortfolioOrchestrator.js';
// NOTE: EnterpriseOrchestrator lives only under lib/ and has lib/ dependencies
// not available in the npm distribution. This line exported './EnterpriseOrchestrator.js',
// which has never existed in src/, so the barrel threw ERR_MODULE_NOT_FOUND on import.
// export { EnterpriseOrchestrator } from './EnterpriseOrchestrator.js';
export { UnifiedDeploymentOrchestrator } from './UnifiedDeploymentOrchestrator.js';

