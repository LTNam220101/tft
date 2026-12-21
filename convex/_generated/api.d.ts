/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as activeSet from "../activeSet.js";
import type * as cmsAccess from "../cmsAccess.js";
import type * as collabPresets from "../collabPresets.js";
import type * as compRoadmap from "../compRoadmap.js";
import type * as content from "../content.js";
import type * as contentDefaults from "../contentDefaults.js";
import type * as contentModel from "../contentModel.js";
import type * as crons from "../crons.js";
import type * as gameRules from "../gameRules.js";
import type * as mutations_champions from "../mutations/champions.js";
import type * as mutations_seed from "../mutations/seed.js";
import type * as optimizer from "../optimizer.js";
import type * as optimizerMeta from "../optimizerMeta.js";
import type * as optimizerMissFortune from "../optimizerMissFortune.js";
import type * as optimizerRoles from "../optimizerRoles.js";
import type * as optimizerSet19 from "../optimizerSet19.js";
import type * as optimizerSetBonuses from "../optimizerSetBonuses.js";
import type * as queries from "../queries.js";
import type * as rankHistory from "../rankHistory.js";
import type * as rankHistoryModel from "../rankHistoryModel.js";
import type * as riot from "../riot.js";
import type * as riotPlayer from "../riotPlayer.js";
import type * as set19BuildSamples from "../set19BuildSamples.js";
import type * as sets from "../sets.js";
import type * as traitLadder from "../traitLadder.js";
import type * as traitLadderSolver from "../traitLadderSolver.js";
import type * as typesafe from "../typesafe.js";
import type * as typesafeCritique from "../typesafeCritique.js";
import type * as typesafeItems from "../typesafeItems.js";
import type * as typesafeOptimizer from "../typesafeOptimizer.js";
import type * as typesafeRoles from "../typesafeRoles.js";
import type * as vnMeta from "../vnMeta.js";
import type * as vnMetaAggregate from "../vnMetaAggregate.js";
import type * as vnMetaModel from "../vnMetaModel.js";
import type * as vnMetaRiot from "../vnMetaRiot.js";
import type * as yearRecap from "../yearRecap.js";
import type * as yearRecapAggregate from "../yearRecapAggregate.js";
import type * as yearRecapModel from "../yearRecapModel.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  activeSet: typeof activeSet;
  cmsAccess: typeof cmsAccess;
  collabPresets: typeof collabPresets;
  compRoadmap: typeof compRoadmap;
  content: typeof content;
  contentDefaults: typeof contentDefaults;
  contentModel: typeof contentModel;
  crons: typeof crons;
  gameRules: typeof gameRules;
  "mutations/champions": typeof mutations_champions;
  "mutations/seed": typeof mutations_seed;
  optimizer: typeof optimizer;
  optimizerMeta: typeof optimizerMeta;
  optimizerMissFortune: typeof optimizerMissFortune;
  optimizerRoles: typeof optimizerRoles;
  optimizerSet19: typeof optimizerSet19;
  optimizerSetBonuses: typeof optimizerSetBonuses;
  queries: typeof queries;
  rankHistory: typeof rankHistory;
  rankHistoryModel: typeof rankHistoryModel;
  riot: typeof riot;
  riotPlayer: typeof riotPlayer;
  set19BuildSamples: typeof set19BuildSamples;
  sets: typeof sets;
  traitLadder: typeof traitLadder;
  traitLadderSolver: typeof traitLadderSolver;
  typesafe: typeof typesafe;
  typesafeCritique: typeof typesafeCritique;
  typesafeItems: typeof typesafeItems;
  typesafeOptimizer: typeof typesafeOptimizer;
  typesafeRoles: typeof typesafeRoles;
  vnMeta: typeof vnMeta;
  vnMetaAggregate: typeof vnMetaAggregate;
  vnMetaModel: typeof vnMetaModel;
  vnMetaRiot: typeof vnMetaRiot;
  yearRecap: typeof yearRecap;
  yearRecapAggregate: typeof yearRecapAggregate;
  yearRecapModel: typeof yearRecapModel;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
