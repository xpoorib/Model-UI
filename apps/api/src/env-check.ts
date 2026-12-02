import 'reflect-metadata';
import { loadEnv } from './config/env';

// Fail fast on invalid configuration before anything else boots.
loadEnv();
