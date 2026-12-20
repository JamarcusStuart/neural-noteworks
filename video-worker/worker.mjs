// Dedicated, offline, one-job container. Do not run media tools inside the API.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants as C, openSync, closeSync, fstatSync, readFileSync, writeFileSync, realpathSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const MiB = 1024 * 1024
function check(ok) {
  if (!ok) throw new Error('Invalid video job')
}
function read(path, limit) {
  const fd = openSync(path, C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    check(stat.isFile() && stat.size > 0 && stat.size <= limit)
    const bytes = readFileSync(fd)
    check(bytes.length === stat.size)
    return bytes
  } finally { closeSync(fd) }
}
function tool(name, args, timeout) {
  const result = spawnSync('/usr/bin/' + name, args, {
    timeout, killSignal: 'SIGKILL', encoding: 'utf8', maxBuffer: 65536,
    env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'pipe']
  })
  check(!result.error && result.status === 0 && !result.signal)
  return result.stdout
}
function probe(input) {
  const data = JSON.parse(tool('ffprobe', ['-v','error', ...input,
    '-show_entries','format=duration:stream=codec_type,codec_name,width,height,duration,nb_frames,pix_fmt:stream_disposition=attached_pic',
    '-of','json'], 3000))
  const videos = data.streams.filter(s => s.codec_type === 'video')
  const v = videos[0]
  check(videos.length === 1 && !v.disposition?.attached_pic && data.streams.length <= 8)
  check(v.width >= 2 && v.height >= 2 && v.width <= 4096 && v.height <= 4096 &&
    v.width * v.height <= 4096 * 2160)
  const duration = Number(data.format.duration)
  check(Number.isFinite(duration) && duration > 0 && duration <= 90)
  return { v, duration }
}
export function encode(path, bytes, output) {
  const iso = bytes.toString('latin1',4,8) === 'ftyp'
  check(iso || bytes.subarray(0,4).toString('hex') === '1a45dfa3')
  // Restrict demuxers. The read-only input is the only media file in the job.
  const input = ['-protocol_whitelist','file','-f',iso ? 'mov' : 'matroska',
    ...(iso ? ['-enable_drefs','0','-use_absolute_path','0'] : []), '-i',path]
  const info = probe(input)
  check(['h264','hevc','vp8','vp9','av1','mpeg4'].includes(info.v.codec_name))
  tool('ffmpeg', ['-nostdin','-v','error','-xerror','-n','-threads','1','-filter_threads','1',
    ...input, '-map','0:v:0','-map','0:a:0?', '-map_metadata','-1','-map_chapters','-1',
    '-sn','-dn','-t','90', '-vf',
    "fps=30,scale=w='min(iw,1280)':h='min(ih,1280)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
    '-c:v','libx264','-preset','veryfast','-crf','24','-pix_fmt','yuv420p','-threads','1',
    '-maxrate','1700k','-bufsize','3400k','-g','60','-c:a','aac','-ac','2','-b:a','96k',
    '-movflags','+faststart','-fs',String(25*MiB),'-f','mp4',output], 35500)
  const data = read(output, 24*MiB)
  const {v,duration} = probe(['-protocol_whitelist','file','-f','mov','-i',output])
  check(v.codec_name === 'h264' && v.pix_fmt === 'yuv420p' && Number(v.nb_frames) > 0)
  check(v.width <= 1280 && v.height <= 1280 && Math.abs(duration - info.duration) < 0.5)
  return { data, width:v.width, height:v.height }
}
function main() {
  process.umask(0o007)
  const env = process.env
  const out = env.WORKER_OUTPUT_DIR
  const stat = lstatSync(out)
  check(realpathSync(out) === '/job/output' && stat.isDirectory() && stat.gid === 2000 &&
    (stat.mode & 0o2007) === 0o2000 && (stat.mode & 0o020) !== 0)
  const job = JSON.parse(read(env.WORKER_DESCRIPTOR_FILE,4096).toString())
  check(job.kind === 'video' && job.jobId === env.WORKER_EXPECTED_JOB_ID && typeof job.jobId === 'string')
  const input = read(env.WORKER_INPUT_FILE,25*MiB)
  check(input.length === job.expectedSize && createHash('sha256').update(input).digest('hex') === job.expectedSha256)
  const {data,width,height} = encode(env.WORKER_INPUT_FILE, input, '/tmp/clip.mp4')
  writeFileSync(join(out,'normalized.mp4'),data,{flag:'wx',mode:0o640})
  console.log(JSON.stringify({status:'processed', jobId:job.jobId, kind:'video',
    outputFile:'normalized.mp4', outputSize:data.length,width,height}))
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main() } catch { console.error('Video rejected or processing limit exceeded'); process.exitCode = 1 }
}
