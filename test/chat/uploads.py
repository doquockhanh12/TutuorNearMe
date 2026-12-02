import warnings
from pathlib import PurePosixPath
from zipfile import is_zipfile

from django.core.files.uploadhandler import FileUploadHandler, StopUpload
from PIL import Image

MAX_FILES = 5
MAX_FILE_BYTES = 10 * 1024 * 1024
MAX_TOTAL_BYTES = 25 * 1024 * 1024
MAX_IMAGE_PIXELS = 24_000_000

IMAGE_TYPES = {
    ".png": ("PNG", "image/png"),
    ".jpg": ("JPEG", "image/jpeg"),
    ".jpeg": ("JPEG", "image/jpeg"),
    ".webp": ("WEBP", "image/webp"),
    ".gif": ("GIF", "image/gif"),
}

DOCUMENT_TYPES = {
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".csv": "text/csv",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
}

FILE_COUNT_ERROR = "Mỗi tin nhắn chỉ được đính kèm tối đa 5 tệp."
FILE_SIZE_ERROR = "Mỗi tệp đính kèm có dung lượng tối đa 10 MiB."
TOTAL_SIZE_ERROR = "Tổng dung lượng tệp đính kèm tối đa 25 MiB."


class MessageUploadLimitHandler(FileUploadHandler):
    def __init__(self, request=None):
        super().__init__(request)
        self.active = (
            request is not None
            and request.path_info.startswith("/api/conversations/")
            and request.path_info.endswith("/messages/")
        )
        self.file_count = 0
        self.total_bytes = 0

    def new_file(self, *args, **kwargs):
        super().new_file(*args, **kwargs)
        if self.active:
            self.file_count += 1
            if self.file_count > MAX_FILES:
                self.reject(FILE_COUNT_ERROR)

    def receive_data_chunk(self, raw_data, start):
        if self.active:
            self.total_bytes += len(raw_data)
            if start + len(raw_data) > MAX_FILE_BYTES:
                self.reject(FILE_SIZE_ERROR)
            if self.total_bytes > MAX_TOTAL_BYTES:
                self.reject(TOTAL_SIZE_ERROR)
        return raw_data

    def file_complete(self, file_size):
        return None

    def reject(self, error):
        self.request.message_upload_error = error
        raise StopUpload(connection_reset=False)


def inspect_upload(upload):
    if not upload.size:
        raise ValueError("Tệp đính kèm đang trống.")
    original_name = PurePosixPath(upload.name.replace("\\", "/")).name
    extension = PurePosixPath(original_name).suffix.lower()
    stem = original_name[:-len(extension)] if extension else original_name
    stem = "".join(char for char in stem if char.isprintable()).strip(" .")
    safe_name = (stem or "tep")[:160 - len(extension)] + extension

    try:
        if extension in IMAGE_TYPES:
            expected_format, content_type = IMAGE_TYPES[extension]
            check_image(upload, expected_format)
            return safe_name, extension, "image", content_type
        if extension in DOCUMENT_TYPES:
            if extension == ".pdf" and not upload.read(5).startswith(b"%PDF-"):
                raise ValueError("Tệp PDF không hợp lệ.")
            if extension in {".docx", ".xlsx", ".pptx"} and not is_zipfile(upload):
                raise ValueError("Tệp Office không hợp lệ.")
            return safe_name, extension, "document", DOCUMENT_TYPES[extension]
        raise ValueError("Định dạng tệp đính kèm chưa được hỗ trợ.")
    finally:
        upload.seek(0)


def check_image(upload, expected_format):
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(upload, formats=[expected_format]) as image:
                if image.width * image.height > MAX_IMAGE_PIXELS:
                    raise ValueError("Ảnh vượt quá giới hạn 24 megapixel.")
                image.verify()
            upload.seek(0)
            with Image.open(upload, formats=[expected_format]) as image:
                image.load()
    except (OSError, SyntaxError, Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise ValueError("Tệp ảnh không hợp lệ hoặc kích thước ảnh quá lớn.") from None
