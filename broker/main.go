package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
)

const (
	dockerPath  = "/usr/bin/docker"
	jobBase     = "/var/lib/neuralnoteworks/jobs"
	exchangeGID = 2000
	apiUID      = 1000
	apiGID      = 1000

	maxInputBytes  = 25 * 1024 * 1024
	maxOutputBytes = 20 * 1024 * 1024
	maxWorkerLog   = 64 * 1024
	workerTimeout  = 50 * time.Second
)

// Set at link time from the ID of the locally built video worker.
var workerImage, videoWorkerImage string

func validPin(videoWorkerImage string) bool {
	if len(videoWorkerImage) != 71 || !strings.HasPrefix(videoWorkerImage, "sha256:") {
		return false
	}
	_, err := hex.DecodeString(videoWorkerImage[7:])
	return err == nil
}

type workerResult struct {
	Status       string `json:"status"`
	JobID        string `json:"jobId"`
	Kind         string `json:"kind"`
	OutputFile   string `json:"outputFile,omitempty"`
	OutputSize   int64  `json:"outputSize,omitempty"`
	Width        int    `json:"width,omitempty"`
	Height       int    `json:"height,omitempty"`
	Pages        int    `json:"pages,omitempty"`
	Operators    int    `json:"operators,omitempty"`
	ExpectedSize int64  `json:"expectedSize,omitempty"`
}

type descriptor struct {
	JobID          string `json:"jobId"`
	Kind           string `json:"kind"`
	ExpectedSize   int64  `json:"expectedSize"`
	ExpectedSHA256 string `json:"expectedSha256"`
}

type limitedBuffer struct {
	bytes.Buffer
	max int
}

func (b *limitedBuffer) Write(p []byte) (int, error) {
	if len(p) > b.max-b.Len() {
		return 0, errors.New("worker output exceeded limit")
	}
	return b.Buffer.Write(p)
}

func newUUID() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	s := hex.EncodeToString(b[:])
	return s[:8] + "-" + s[8:12] + "-" + s[12:16] + "-" +
		s[16:20] + "-" + s[20:], nil
}

func makeDirectory(path string, mode os.FileMode) error {
	if err := os.Mkdir(path, 0700); err != nil {
		return err
	}
	if err := os.Chown(path, -1, exchangeGID); err != nil {
		return err
	}
	return os.Chmod(path, mode.Perm()|os.ModeSetgid)
}

func writePrivateFile(path string, data []byte) error {
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}

	_, writeErr := f.Write(data)
	closeErr := f.Close()
	if writeErr != nil {
		return writeErr
	}
	if closeErr != nil {
		return closeErr
	}
	if err := os.Chown(path, -1, exchangeGID); err != nil {
		return err
	}
	return os.Chmod(path, 0640)
}

func dockerEnvironment() []string {
	return []string{
		"PATH=/usr/bin:/bin",
		"LC_ALL=C",
		"DOCKER_HOST=unix:///var/run/docker.sock",
	}
}

func cleanupContainer(name string) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, dockerPath, "rm", "-f", name)
	cmd.Env = dockerEnvironment()
	_ = cmd.Run()
}

func validImageResult(result workerResult) bool {
	return result.Status == "processed" &&
		result.OutputFile == "normalized.webp" &&
		result.OutputSize >= 1 &&
		result.OutputSize <= maxOutputBytes &&
		result.Width >= 1 &&
		result.Width <= 10000 &&
		result.Height >= 1 &&
		result.Height <= 10000 &&
		result.Width*result.Height <= 40_000_000
}

func decodeResult(data []byte) (workerResult, error) {
	var result workerResult
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()

	if err := decoder.Decode(&result); err != nil {
		return result, err
	}

	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		return result, errors.New("unexpected trailing worker output")
	}

	return result, nil
}

func runWorker(
	ctx context.Context,
	jobID, kind, inputDir, descriptorDir, outputDir string,
) ([]byte, string, error) {
	containerName := "neural-worker-" + strings.ReplaceAll(jobID, "-", "")
	defer cleanupContainer(containerName)

	image, script := workerImage, "dist/worker.js"
	if kind == "video" {
		if !validPin(videoWorkerImage) || !validPin(workerImage) {
			return nil, "", errors.New("video worker image is not pinned")
		}
		image, script = videoWorkerImage, "dist/worker.mjs"
	}
	args := []string{
		"run",
		"--rm",
		"--pull=never",
		"--name", containerName,
		"--label", "com.neural-noteworking.worker=true",
		"--network=none",
		"--read-only",
		"--cap-drop=ALL",
		"--security-opt=no-new-privileges:true",
		"--memory=512m",
		"--memory-swap=512m",
		"--cpus=1",
		"--pids-limit=64",
		"--shm-size=16m",
		"--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=64m",
		"--init",
		"--user=2001:2001",
		"--group-add=2000",
		"--workdir=/app",
		"--log-driver=json-file",
		"--log-opt", "max-size=1m",
		"--log-opt", "max-file=1",
		"--mount", "type=bind,src=" + inputDir + ",dst=/job/input,readonly",
		"--mount", "type=bind,src=" + descriptorDir + ",dst=/job/descriptor,readonly",
		"--mount", "type=bind,src=" + outputDir + ",dst=/job/output",
		"--env=NODE_ENV=production",
		"--env=WORKER_INPUT_FILE=/job/input/input.bin",
		"--env=WORKER_DESCRIPTOR_FILE=/job/descriptor/job.json",
		"--env=WORKER_OUTPUT_DIR=/job/output",
		"--env=WORKER_EXPECTED_JOB_ID=" + jobID,
		"--entrypoint=node",
		image, script,
	}

	cmd := exec.CommandContext(ctx, dockerPath, args...)
	cmd.Env = dockerEnvironment()

	stdout := &limitedBuffer{max: maxWorkerLog}
	stderr := &limitedBuffer{max: maxWorkerLog}
	cmd.Stdout = stdout
	cmd.Stderr = stderr

	err := cmd.Run()
	if err != nil {
		log.Printf("worker job %s failed: %v; stderr=%q", jobID, err, stderr.String())
		return nil, stderr.String(), err
	}

	return stdout.Bytes(), stderr.String(), nil
}

func writeError(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": message})
}

func handleJob(w http.ResponseWriter, r *http.Request, kind string, semaphore chan struct{}) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	if r.ContentLength > maxInputBytes {
		writeError(w, http.StatusRequestEntityTooLarge, "Input exceeds 25 MiB")
		return
	}

	select {
	case semaphore <- struct{}{}:
		defer func() { <-semaphore }()
	default:
		writeError(w, http.StatusServiceUnavailable, "Worker capacity is full")
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), workerTimeout)
	defer cancel()

	jobID, err := newUUID()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Could not create job")
		return
	}

	jobRoot, err := os.MkdirTemp(jobBase, "job-")
	if err != nil {
		log.Printf("job %s: temporary directory creation failed: %v", jobID, err)
		writeError(w, http.StatusInternalServerError, "Could not create job")
		return
	}
	defer func() {
		if err := os.RemoveAll(jobRoot); err != nil {
			log.Printf("job %s: cleanup failed: %v", jobID, err)
		}
	}()

	inputDir := filepath.Join(jobRoot, "input")
	descriptorDir := filepath.Join(jobRoot, "descriptor")
	outputDir := filepath.Join(jobRoot, "output")

	for _, item := range []struct {
		path string
		mode os.FileMode
	}{
		{inputDir, 02750},
		{descriptorDir, 02750},
		{outputDir, 02770},
	} {
		if err := makeDirectory(item.path, item.mode); err != nil {
			log.Printf("job %s: directory setup failed: %v", jobID, err)
			writeError(w, http.StatusInternalServerError, "Could not prepare job")
			return
		}
	}

	inputPath := filepath.Join(inputDir, "input.bin")
	inputFile, err := os.OpenFile(inputPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Could not prepare input")
		return
	}

	hash := sha256.New()
	size, copyErr := io.Copy(
		io.MultiWriter(inputFile, hash),
		io.LimitReader(r.Body, maxInputBytes+1),
	)
	closeErr := inputFile.Close()

	if copyErr != nil || closeErr != nil {
		writeError(w, http.StatusBadRequest, "Could not read input")
		return
	}
	if size < 1 || size > maxInputBytes {
		writeError(w, http.StatusRequestEntityTooLarge, "Input must be between 1 byte and 25 MiB")
		return
	}
	if err := os.Chown(inputPath, -1, exchangeGID); err != nil {
		writeError(w, http.StatusInternalServerError, "Could not prepare input")
		return
	}
	if err := os.Chmod(inputPath, 0640); err != nil {
		writeError(w, http.StatusInternalServerError, "Could not prepare input")
		return
	}

	desc := descriptor{
		JobID:          jobID,
		Kind:           kind,
		ExpectedSize:   size,
		ExpectedSHA256: hex.EncodeToString(hash.Sum(nil)),
	}
	descBytes, err := json.Marshal(desc)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Could not create descriptor")
		return
	}
	if err := writePrivateFile(filepath.Join(descriptorDir, "job.json"), descBytes); err != nil {
		writeError(w, http.StatusInternalServerError, "Could not create descriptor")
		return
	}

	stdout, _, err := runWorker(
		ctx, jobID, kind, inputDir, descriptorDir, outputDir,
	)
	if err != nil {
		if ctx.Err() != nil {
			writeError(w, http.StatusGatewayTimeout, "Worker deadline exceeded")
		} else {
			writeError(w, http.StatusUnprocessableEntity, "Worker rejected or could not process the input")
		}
		return
	}

	result, err := decodeResult(stdout)
	if err != nil || result.JobID != jobID || result.Kind != kind {
		writeError(w, http.StatusBadGateway, "Invalid worker response")
		return
	}

	if kind == "pdf" {
		if result.Status != "validated" ||
			result.Pages < 1 || result.Pages > 500 ||
			result.Operators < 0 || result.Operators > 500000 ||
			result.ExpectedSize != size {
			writeError(w, http.StatusBadGateway, "Invalid PDF validation result")
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("X-Worker-Job-ID", jobID)
		_ = json.NewEncoder(w).Encode(result)
		return
	}

	name, mime, limit, prefix := "normalized.webp", "image/webp", int64(maxOutputBytes), "X-Image-"
	if kind == "video" {
		name, mime, limit, prefix = "normalized.mp4", "video/mp4", 24*1024*1024, "X-Video-"
		if result.Status != "processed" || result.OutputFile != name ||
			result.OutputSize < 12 || result.OutputSize > limit ||
			result.Width < 2 || result.Width > 1280 || result.Height < 2 || result.Height > 1280 {
			writeError(w, http.StatusBadGateway, "Invalid video result")
			return
		}
	} else if !validImageResult(result) {
		writeError(w, http.StatusBadGateway, "Invalid image processing result")
		return
	}

	outputPath := filepath.Join(outputDir, name)
	outputFile, err := os.OpenFile(outputPath, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if err != nil {
		writeError(w, http.StatusBadGateway, "Worker output is missing")
		return
	}
	defer outputFile.Close()

	info, err := outputFile.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() != result.OutputSize {
		writeError(w, http.StatusBadGateway, "Worker output failed file checks")
		return
	}

	output, err := io.ReadAll(io.LimitReader(outputFile, limit+1))
	if err != nil || len(output) != int(result.OutputSize) ||
		len(output) < 12 ||
		(kind == "video" && string(output[4:8]) != "ftyp") ||
		(kind == "image" && (string(output[:4]) != "RIFF" || string(output[8:12]) != "WEBP")) {
		writeError(w, http.StatusBadGateway, "Unexpected worker output")
		return
	}

	w.Header().Set("Content-Type", mime)
	w.Header().Set("Content-Length", strconv.Itoa(len(output)))
	w.Header().Set("X-Worker-Job-ID", jobID)
	w.Header().Set(prefix+"Width", strconv.Itoa(result.Width))
	w.Header().Set(prefix+"Height", strconv.Itoa(result.Height))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(output)
}

type credentialListener struct {
	net.Listener
}

func (l *credentialListener) Accept() (net.Conn, error) {
	for {
		conn, err := l.Listener.Accept()
		if err != nil {
			return nil, err
		}

		unixConn, ok := conn.(*net.UnixConn)
		if !ok {
			_ = conn.Close()
			continue
		}

		rawConn, err := unixConn.SyscallConn()
		if err != nil {
			_ = conn.Close()
			continue
		}

		var cred *syscall.Ucred
		var controlErr error

		err = rawConn.Control(func(fd uintptr) {
			cred, controlErr = syscall.GetsockoptUcred(
				int(fd),
				syscall.SOL_SOCKET,
				syscall.SO_PEERCRED,
			)
		})
		if err != nil || controlErr != nil || cred == nil ||
			cred.Uid != apiUID || cred.Gid != apiGID {
			_ = conn.Close()
			continue
		}

		return conn, nil
	}
}

func run() error {
	if !validPin(videoWorkerImage) || !validPin(workerImage) {
		return errors.New("missing video worker image ID")
	}
	listenPID, err := strconv.Atoi(os.Getenv("LISTEN_PID"))
	if err != nil || listenPID != os.Getpid() || os.Getenv("LISTEN_FDS") != "1" {
		return errors.New("expected exactly one systemd-activated listening socket")
	}

	socketFile := os.NewFile(3, "neural-broker.socket")
	if socketFile == nil {
		return errors.New("systemd socket descriptor is missing")
	}
	listener, err := net.FileListener(socketFile)
	_ = socketFile.Close()
	if err != nil {
		return err
	}
	defer listener.Close()

	unixListener, ok := listener.(*net.UnixListener)
	if !ok {
		return errors.New("activated listener is not a Unix socket")
	}
	unixListener.SetUnlinkOnClose(false)

	semaphore := make(chan struct{}, 2)
	mux := http.NewServeMux()

	mux.HandleFunc("/healthz", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("/v1/jobs/image", func(w http.ResponseWriter, r *http.Request) {
		handleJob(w, r, "image", semaphore)
	})
	mux.HandleFunc("/v1/jobs/video", func(w http.ResponseWriter, r *http.Request) {
		handleJob(w, r, "video", semaphore)
	})
	mux.HandleFunc("/v1/jobs/pdf", func(w http.ResponseWriter, r *http.Request) {
		handleJob(w, r, "pdf", semaphore)
	})

	server := &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       60 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       15 * time.Second,
		MaxHeaderBytes:    16 * 1024,
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer stop()

	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		defer cancel()
		_ = server.Shutdown(shutdownCtx)
	}()

	log.Printf("neural-broker listening through systemd socket activation")
	err = server.Serve(&credentialListener{Listener: unixListener})
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}

func main() {
	if err := run(); err != nil {
		log.Fatal(fmt.Errorf("neural-broker: %w", err))
	}
}
