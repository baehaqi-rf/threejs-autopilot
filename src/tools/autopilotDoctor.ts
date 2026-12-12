import { runDoctor } from '../lib/doctor.js';

export async function autopilotDoctor(input?: { probeGpu?: boolean }) {
  return await runDoctor({ probeGpu: input?.probeGpu ?? false });
}
