const AWS = require("aws-sdk")
const multipart = require("parse-multipart")
const s3 = new AWS.S3()
const bluebird = require("bluebird")

/**
 * S3에 파일을 업로드하는 비동기 함수입니다.
 * @param {*} event 
 * @param {*} context 
 */
exports.handler = async function (event, context) {
    const result = []
    try {
        // Base64로 인코딩된 body 데이터를 버퍼로 변환
        const bodyBuffer = Buffer.from(event.body, "base64")

        // Content-Type boundary 추출(대소문자 구분 없이 가져오기)
        const contentType = event.headers["content-type"] || event.headers["Content-Type"]
        if (!contentType) {
            throw new Error("Content-Type header is missing")
        }

        // 멀티파트 바운더리 추출
        const boundary = multipart.getBoundary(contentType)
        // 멀티파트 데이터 파싱
        const parts = multipart.Parse(bodyBuffer, boundary)

        // 파일 처리 및 S3 업로드
        const files = getFiles(parts)
        await bluebird.map(files, async (file) => {
            const data = await upload(file)
            result.push({
                status: 201,
                message: "File upload success",
                file_url: data.Location, // S3 업로드 URL
                file_name: file.uploadFile.name,
                file_size: file.uploadFile.size
            })
        })
        // 업로드 완료 후 첫 번째 파일의 URL 반환
        if (result.length > 0) {
            const response = {
                statusCode: 201,
                headers: {
                    "Access-Control-Allow-Origin": "*", // CORS 헤더 추가
                    "Access-Control-Allow-Headers": "*", // 필요한 경우 헤더 추가
                    "Access-Control-Allow-Methods": "OTIONS,POST,GET", // 허용할 HTTP 메서드

                },
                body: JSON.stringify({
                    status: 201,
                    message: "File upload success",
                    data: {
                        filePath: result[0].file_url, // 첫 번째 파일의 URL 반환
                    }
                })
            }
            return response
        } else {
            throw new Error("File upload failed: No result data")
        }

    } catch (error) {
        // 에러 응답 객체 생성 및 반환
        console.error("!!! CRITICAL ERROR IN CATCH BLOCK !!!");
        console.log(JSON.stringify(error));
        const errorResponse = {
            statusCode: 500,
            headers: {
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Headers": "*",
                "Access-Control-Allow-Methods": "OPTIONS,POST,GET",
            },
            body: JSON.stringify({
                status: 500,
                message: "File upload failed",
                error: error.message,
            })
        }
        return errorResponse
    }
}

/**
 * S3에 파일을 업로드하는 함수
 * @param {*} file 
 * @returns 
 */
const upload = function (file) {
    return s3.upload(file.params).promise()
}

/**
 * 멀티파트 데이터를 S3에 올릴 파일 객체로 변환하는 함수
 * @param {*} parts 
 * @returns 
 */
const getFiles = function (parts) {
    // 파일 객체 배열 생성
    const files = []
    // 각 파트에 대해 S3 업로드 파라미터 설정
    parts.forEach((part) => {
        const buffer = part.data;
        if (!buffer) {
            throw new Error("Buffer is not defined. File data is missing.")
        }
        const fileOriginalName = part.filename || 'default-filename'
        const fieldName = part.name || 'profileImage'

        // 고유한 파일명 생성
        const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
        const fileExtension = fileOriginalName.split('.').pop();
        const fileFullName = `${fieldName}-${uniqueSuffix}.${fileExtension}`;

        // S3에 저장될 경로
        const filefullPath = `public/image/profile/${fileFullName}`

        // S3 업로드 파라미터 설정(버킷, 키, 바디, 콘텐츠 타입)
        const params = {
            Bucket: 'jayoon-bucket',
            Key: filefullPath,
            Body: buffer,
            ContentType: part.type,
        }

        const uploadFile = {
            size: buffer.length,
            type: part.type,
            name: fileFullName,
            full_path: filefullPath
        }
        // 배열 저장
        files.push({ params, uploadFile })
    })
    return files
}
