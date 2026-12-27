package s3

import (
	"context"
	"errors"
	"net"
	"strings"

	"github.com/aws/smithy-go"
	smithyhttp "github.com/aws/smithy-go/transport/http"
)

// IsPermanent reports whether retrying the S3 operation is unlikely to help.
// Authentication, missing keys/buckets and guard mismatches must pause an
// operator's attention instead of burning retries.
func IsPermanent(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return false
	}
	var re *smithyhttp.ResponseError
	if errors.As(err, &re) {
		switch re.HTTPStatusCode() {
		case 400, 401, 403, 404, 409, 412:
			return true
		}
	}
	var ae smithy.APIError
	if errors.As(err, &ae) {
		switch e := ae.ErrorCode(); e {
		case "AccessDenied", "InvalidAccessKeyId", "SignatureDoesNotMatch", "NoSuchBucket", "NoSuchKey", "PreconditionFailed", "InvalidArgument", "NotImplemented", "BadDigest", "XAmzContentSHA256Mismatch":
			return true
		}
	}
	return false
}

func IsRetryable(err error) bool {
	if err == nil || errors.Is(err, context.Canceled) || IsPermanent(err) {
		return false
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return false
	}
	var re *smithyhttp.ResponseError
	if errors.As(err, &re) {
		switch re.HTTPStatusCode() {
		case 408, 425, 429:
			return true
		}
		return re.HTTPStatusCode() >= 500
	}
	var nerr net.Error
	if errors.As(err, &nerr) {
		return true
	}
	// A reset/EOF from an object store is normally transient. Do not retry
	// protocol errors that look like permanent local misuse.
	msg := strings.ToLower(err.Error())
	for _, needle := range []string{"connection reset", "unexpected eof", "timeout", "temporarily unavailable"} {
		if strings.Contains(msg, needle) {
			return true
		}
	}
	return false
}
