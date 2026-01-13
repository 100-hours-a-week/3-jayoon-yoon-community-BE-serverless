const AWS = require("aws-sdk")
const multipart = require("parse-multipart")
const bluebird = require("bluebird")

const SUCCESS_FILE_UPLOAD = "File upload success"

const FAIL_CONTENT_TYPE_MISSING = "Content-Type header is missing"
const FAIL_NO_RESULT_DATA = "File upload failed: No result data"
const FAIL_NOT_ENOUGH_DATA = "File upload failed: Minimum 1 file, maximum 5 files are allowed."
const FAIL_FILE_UPLOAD = "File upload failed"
const FAIL_BUFFER_UNDEFINED = "Buffer is not defined. File data is missing."
const FAIL_FILE_SIZE_EXCEEDED = "File size exceeds the limit of 6MB"
const FAIL_INVALID_FILE_TYPE = "Invalid file type. Only JPG, JPEG, and PNG are allowed."

const CREATED = 201
const INTERNAL_SERVER_ERROR = 500

const MAX_FILE_SIZE = 6 * 1024 * 1024; // 6MB

/**
 * 응답으로 줄 헤더를 설정합니다. 이를 설정하지 않으면 getErrorResponse를 받습니다.
 */
const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "OPTIONS,POST,GET",
    "Content-Type": "application/json",
}

const bucketName = "jayoon-bucket"

/**
 * S3 파일 업로드 요청을 처리하는 Lambda 핸들러 함수입니다.
 * @param {*} event HTTP Request Message입니다.
 * @param {*} context 사용하지 않아서 제거했습니다.
 */
exports.handler = async (event) => {
    try {
        const contentType = event.headers["content-type"] || event.headers["Content-Type"]
        if (!contentType) {
            throw new Error(FAIL_CONTENT_TYPE_MISSING)
        }

        const parts = parseManager.getParts(event, contentType)
        const files = parseManager.getFiles(parts)
        const result = []
        await s3Client.uploadFilesToS3(files, result)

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
    const data = []
    result.forEach((item) => {
        data.push(item.file_url)
    })

    return {
        statusCode: CREATED,
        headers,
        body: JSON.stringify({
            status: CREATED,
            message: SUCCESS_FILE_UPLOAD,
            data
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
    console.error("Error occurred:", error.message);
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

class S3Client {
    constructor() {
        this.s3 = new AWS.S3();
    }
    
    /**
     * 파일들을  S3에 업로드하고, 클라이언트에게 줄 데이터를 담은 응답 객체를 생성합니다.
     * 
     * @param {*} files 
     * @param {*} result 
     */
    uploadFilesToS3 = async (files, result) => {
        await bluebird.map(files, async (file) => {
            const data = await this.upload(file)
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
    upload = (file) => {
        return this.s3.upload(file.params).promise()
    }
}
const s3Client = new S3Client();

class ParseManager {

    /**
     * 멀티파트 데이터를 S3에 올릴 파일 객체로 변환하는 함수
     * 
     * parse-multipart 라이브러리는 name을 주지 않습니다.
     * 라이브러리 변경 없이 프로필 사진과 게시물 사진을 분리하여 저장하려면 name을 클라이언트에서 다른 방식으로 보내야 합니다.
     * @param {*} parts 
     * @returns 
     */
    getFiles = (parts) => {
        const PROFILE_IMAGE_PATH = "public/image/profile/"
        const POST_IMAGE_PATH = "public/image/post/" // 향후 게시물 이미지 업로드 기능 구현 시 사용 예정
        const files = []
        if (parts.length < 1 || parts.length > 5) {
            throw new Error(FAIL_NOT_ENOUGH_DATA)
        }
        
        parts.forEach((part) => {
            const buffer = part.data;
            if (!buffer) {
                throw new Error(FAIL_BUFFER_UNDEFINED)
            }
            if (buffer.length > MAX_FILE_SIZE) {
                throw new Error(FAIL_FILE_SIZE_EXCEEDED)
            }
            
            const fileOriginalName = part.filename || 'default-filename'
            const fieldName = part.name || 'image'
            const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;

            const allowedExtensions = ['jpg', 'jpeg', 'png'];
            const fileExtension = fileOriginalName.split('.').pop().toLowerCase();
            if (!allowedExtensions.includes(fileExtension)) {
                throw new Error(FAIL_INVALID_FILE_TYPE)
            }

            const fileFullName = `${fieldName}-${uniqueSuffix}.${fileExtension}`;

            const fileFullPath = `${PROFILE_IMAGE_PATH}${fileFullName}`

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
            files.push({ params, uploadFile })
        })
        return files
    }

    /**
     * 멀티파트 바운더리를 추출하고, Base64로 인코딩된 바디 데이터를 버퍼로 변환 후 바운더리 문자열을 통해 파싱하는 함수
     * 
     * boundary로 멀티파트 데이터를 분리합니다.
     * @param {*} event HTTP Request Message입니다
     * @param {[String]} contentType {Content-Type: multipart/form-data; boundary=-------085708867xxxx}
     * @returns 
     */
    getParts = (event, contentType) => {
        const ENCODING_TYPE = "base64"
        const boundary = multipart.getBoundary(contentType)
        const bodyBuffer = Buffer.from(event.body, ENCODING_TYPE)

        return multipart.Parse(bodyBuffer, boundary)
    }
}
const parseManager = new ParseManager()