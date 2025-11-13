const AWS = require("aws-sdk")
const multipart = require("parse-multipart")
const s3 = new AWS.S3()
const bluebird = require("bluebird")

const SUCCESS_FILE_UPLOAD = "File upload success"

const FAIL_CONTENT_TYPE_MISSING = "Content-Type header is missing"
const FAIL_NO_RESULT_DATA = "File upload failed: No result data"
const FAIL_FILE_UPLOAD = "File upload failed"
const FAIL_BUFFER_UNDEFINED = "Buffer is not defined. File data is missing."

const CREATED = 201
const INTERNAL_SERVER_ERROR = 500

const headers = {
    "Access-Control-Allow-Origin": "*", // CORS 헤더 추가
    "Access-Control-Allow-Headers": "*", // 필요한 경우 헤더 추가
    "Access-Control-Allow-Methods": "OTIONS,POST,GET", // 허용할 HTTP 메서드
}

const bucketName = "jayoon-bucket"

/**
 * S3에 파일을 업로드하는 비동기 함수입니다.
 * @param {*} event 
 * @param {*} context 
 */
exports.handler = async (event, context) => {
    try {
        const contentType = event.headers["content-type"] || event.headers["Content-Type"]
        if (!contentType) {
            throw new Error(FAIL_CONTENT_TYPE_MISSING)
        }

        // 멀티파트 바운더리 추출
        const boundary = multipart.getBoundary(contentType)
        // Base64로 인코딩된 body 데이터를 버퍼로 변환 후 멀티파트 데이터 파싱
        const bodyBuffer = Buffer.from(event.body, "base64")
        const parts = multipart.Parse(bodyBuffer, boundary)

        // 파일 처리 및 S3 업로드
        const files = getFiles(parts)
        const result = []
        await uploadFilesToS3(files, result)

        // 업로드 완료 후 첫 번째 파일의 URL 반환
        if (result.length > 0) {
            return getSuccessResponse(result)
        } else {
            throw new Error(FAIL_NO_RESULT_DATA)
        }
    } catch (error) {
        return getErrorResponse(error)
    }
}

/**
 * 성공 응답을 생성합니다.
 * 
 * @param {*} result 
 * @returns 
 */
const getSuccessResponse = (result) => {
    return {
        statusCode: CREATED,
        headers,
        body: JSON.stringify({
            status: CREATED,
            message: SUCCESS_FILE_UPLOAD,
            data: {
                filePath: result[0].file_url, // 첫 번째 파일의 URL 반환
            }
        })
    }
}

/**
 * 에러 응답을 생성합니다.
 * 
 * 디버깅을 위해 아래 코드를 추가 가능합니다.
    console.error("!!! CRITICAL ERROR IN CATCH BLOCK !!!");
    console.log(JSON.stringify(error));
 * @param {*} error 
 * @returns 
 */
const getErrorResponse = (error) => {
    return {
        statusCode: INTERNAL_SERVER_ERROR,
        headers,
        body: JSON.stringify({
            status: INTERNAL_SERVER_ERROR,
            message: FAIL_FILE_UPLOAD,
            error: error.message,
        })
    }
}

/**
 * 
 * @param {*} files 
 * @param {*} result 
 */
const uploadFilesToS3 = async (files, result) => {
    await bluebird.map(files, async (file) => {
        const data = await upload(file)
        result.push({
            status: CREATED,
            message: SUCCESS_FILE_UPLOAD,
            file_url: data.Location, // S3 업로드 URL
            file_name: file.uploadFile.name,
            file_size: file.uploadFile.size
        })
    })
}

/**
 * S3에 파일을 업로드하는 함수
 * 
 * S3에 보내는 요청에 대해 디버깅이 필요한 경우 아래 코드를 사용하세요.
 * console.log("Attempting S3 upload with params:", JSON.stringify(file.params));
 * @param {*} file 
 * @returns 
 */
const upload = (file) => {
    return s3.upload(file.params).promise()
}

/**
 * 멀티파트 데이터를 S3에 올릴 파일 객체로 변환하는 함수
 * @param {*} parts 
 * @returns 
 */
const getFiles = (parts) => {
    // 파일 객체 배열 생성
    const files = []
    // 각 파트에 대해 S3 업로드 파라미터 설정
    parts.forEach((part) => {
        const buffer = part.data;
        if (!buffer) {
            throw new Error(FAIL_BUFFER_UNDEFINED)
        }
        const fileOriginalName = part.filename || 'default-filename'
        const fieldName = part.name || 'profileImage'

        const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
        const fileExtension = fileOriginalName.split('.').pop();
        const fileFullName = `${fieldName}-${uniqueSuffix}.${fileExtension}`;

        // S3에 저장될 경로
        const fileFullPath = `public/image/profile/${fileFullName}`

        // S3 업로드 파라미터 설정(버킷, 키, 바디, 콘텐츠 타입)
        const params = {
            Bucket: bucketName,
            Key: fileFullPath,
            Body: buffer,
            ContentType: part.type,
        }

        const uploadFile = {
            size: buffer.length,
            type: part.type,
            name: fileFullName,
            full_path: fileFullPath
        }
        // 배열 저장
        files.push({ params, uploadFile })
    })
    return files
}