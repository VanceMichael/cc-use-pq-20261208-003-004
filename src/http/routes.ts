import {amend,draft,register,submit} from '../deposit/versions.js';
import {depositView,reviewInbox,verdict} from '../deposit/review.js';
import {publish,withdraw} from '../release/publication.js';
import {browse,cite} from '../release/catalog.js';
import {versionChange} from '../release/changes.js';
import {applications,decideAccess,requestAccess,revoke} from '../access/applications.js';
import {receipts,retrieve} from '../access/downloads.js';
import {audit,usage} from '../steward/audit.js';
import {dashboard,workload} from '../steward/work.js';
import {checkStored,matchManifest} from '../steward/manifest-check.js';
import type {Actor,State} from '../model.js';
import {fields,id} from '../common.js';

import {setList,readList,myLists} from '../reuse/reading-list.js';
import {freeze,archived,listChanges} from '../reuse/export.js';
import {reportIssue,decideIssue,issues} from '../steward/issues.js';
import {activity,exposure} from '../steward/transparency.js';
import {curatorMaterial,inspectDraft} from '../deposit/inspection.js';
import {relate,retire,relatives,sourcesOf} from '../release/relations.js';
import {accessGuide,reviewRequest} from '../access/explain.js';
import {inventory,occurrence} from '../steward/inventory.js';
import {bibliography,verifyBibliography} from '../reuse/citation-formats.js';
import {depositHistory,compareDeposits} from '../deposit/history.js';
import {changesFeed,soon} from '../release/feeds.js';

import {accessPlan,approvalTimeline} from '../access/planning.js';
import {officeView,registerExport} from '../steward/report-exports.js';

import {profileFiles,checkSpecification} from '../deposit/quality.js';
import {coverageOf} from '../reuse/coverage.js';
import {followCorrections,unanswered} from '../steward/resolution.js';

import {verifyState,versionReferences} from '../storage/integrity-report.js';
import {licenseView,recommend} from '../release/licenses.js';
import {verifyReads} from '../access/receipts-check.js';

type Action=(ctx:{state:State;actor:Actor;at:string},raw:unknown)=>unknown;
export const writes={
  'dataset':register,
  'deposit':draft,
  'amend':amend,
  'submit':submit,
  'verdict':verdict,
  'publish':publish,
  'withdraw':withdraw,
  'apply':requestAccess,
  'decide':decideAccess,
  'revoke':revoke,
  'download':retrieve,
  'set-list':setList,
  'freeze-list':freeze,
  'report-issue':reportIssue,
  'decide-issue':decideIssue,
  'relate':relate,
  'retire-relation':retire
} satisfies Record<string,Action>;
export const reads={
  'deposit': ({state,actor},raw)=>depositView(state,actor,id(fields(raw,['id']).id)),
  'inbox': ({state,actor},raw)=>{fields(raw,[]); return reviewInbox(state,actor);},
  'catalog': ({state,at},raw)=>browse(state,raw,at),
  'cite': ({state,at},raw)=>cite(state,id(fields(raw,['id']).id),at),
  'compare': ({state,at},raw)=>versionChange(state,raw,at),
  'applications': ({state,actor},raw)=>applications(state,actor,raw),
  'receipts': ({state,actor},raw)=>receipts(state,actor,raw),
  'audit': ({state,actor},raw)=>audit(state,actor,raw),
  'usage': ({state,actor},raw)=>usage(state,actor,raw),
  'workload': ({state,actor,at},raw)=>workload(state,actor,raw,at),
  'dashboard': ({state,actor,at},raw)=>dashboard(state,actor,raw,at),
  'manifest': ({state},raw)=>matchManifest(state,raw),
  'my-lists': ({state,actor},raw)=>{fields(raw,[]); return myLists(state,actor);},
  'reading-list': ({state,actor,at},raw)=>readList(state,actor,raw,at),
  'archived-list': ({state,actor},raw)=>archived(state,actor,raw),
  'list-changes': ({state,actor},raw)=>listChanges(state,actor,raw),
  'issues': ({state,actor},raw)=>issues(state,actor,raw),
  'activity': ({state,actor},raw)=>activity(state,actor,raw),
  'exposure': ({state,at},raw)=>exposure(state,raw,at),
  'inspect-draft': ({state,actor},raw)=>inspectDraft(state,actor,raw),
  'review-file': ({state,actor},raw)=>curatorMaterial(state,actor,raw),
  'relations': ({state},raw)=>relatives(state,raw),
  'sources-of': ({state},raw)=>sourcesOf(state,raw),
  'access-guide': ({state,actor,at},raw)=>accessGuide(state,actor,raw,at),
  'review-request': ({state,actor,at},raw)=>reviewRequest(state,actor,raw,at),
  'inventory': ({state,actor},raw)=>inventory(state,actor,raw),
  'occurrence': ({state,actor},raw)=>occurrence(state,actor,raw),
  'bibliography': ({state},raw)=>bibliography(state,raw),
  'verify-bibliography': ({state},raw)=>verifyBibliography(state,raw),
  'deposit-history': ({state,actor},raw)=>depositHistory(state,actor,raw),
  'compare-deposits': ({state,actor},raw)=>compareDeposits(state,actor,raw),
  'changes-feed': ({state},raw)=>changesFeed(state,raw),
  'soon': ({state,at},raw)=>soon(state,raw,at),
  'access-plan': ({state,actor,at},raw)=>accessPlan(state,actor,raw,at),
  'approval-timeline': ({state,actor,at},raw)=>approvalTimeline(state,actor,raw,at),
  'office-view': ({state,actor},raw)=>officeView(state,actor,raw),
  'register-export': ({state,actor},raw)=>registerExport(state,actor,raw),
  'profile-files': ({state,actor},raw)=>profileFiles(state,actor,raw),
  'check-specification': ({state,actor},raw)=>checkSpecification(state,actor,raw),
  'coverage-of': ({state,actor},raw)=>coverageOf(state,actor,raw),
  'follow-corrections': ({state,actor},raw)=>followCorrections(state,actor,raw),
  'unanswered': ({state,actor},raw)=>unanswered(state,actor,raw),
  'verify-state': ({state,actor},raw)=>verifyState(state,actor,raw),
  'version-references': ({state,actor},raw)=>versionReferences(state,actor,raw),
  'license-view': ({state,at},raw)=>licenseView(state,raw,at),
  'recommend': ({state,at},raw)=>recommend(state,raw,at),
  'verify-reads': ({state,actor},raw)=>verifyReads(state,actor,raw),
  'check-stored': ({state,actor},raw)=>checkStored(state,actor,raw)
} satisfies Record<string,Action>;
