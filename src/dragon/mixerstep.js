// The mixer only writes a bone when its animated value changes, so additive
// offsets (head look, wing flare) would stack. Restore the clean pose first.
export function stepMixer(mixer, bones, dt) {
  const list = Object.values(bones).filter((b) => b?.quaternion);
  for (const b of list) if (b.userData.clean) b.quaternion.copy(b.userData.clean);
  mixer.update(dt);
  for (const b of list) (b.userData.clean ||= b.quaternion.clone()).copy(b.quaternion);
}
